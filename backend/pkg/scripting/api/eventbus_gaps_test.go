// 本文件补 eventbus.go 既有测试（eventbus_test.go）未覆盖的分支：
//   - nil manager 的 fail-closed 空模块；
//   - subscribe_async / publish_async（异步订阅路径）；
//   - serialize 非 nil 的串行入口注入路径（P2 修复点：引擎全局锁串行执行）；
//   - Lua handler 抛错 → "lua handler error: %w" 包装；
//   - publish 表形态缺 type 的 RaiseError；
//   - create_event 对 nil data 的字段缺省。
package api

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	bLogger "github.com/tx7do/kratos-bootstrap/logger"
	lua "github.com/yuin/gopher-lua"

	"github.com/tx7do/go-utils/eventbus"
)

func TestEventBusAPI_NilManager(t *testing.T) {
	L := lua.NewState()
	defer L.Close()
	RegisterEventBus(L, nil, bLogger.NewHelper(bLogger.NopLogger()), nil)

	require.NoError(t, L.DoString(`
		local eb = require "kratos_eventbus"
		assert(type(eb) == "table", "module should be a table")
		assert(eb.subscribe == nil, "nil manager must not expose subscribe")
		assert(eb.publish == nil, "nil manager must not expose publish")
	`))
}

// TestEventBusAPI_SubscribeAsync 等待 Lua 回调完成，再释放解释器。
func TestEventBusAPI_SubscribeAsync(t *testing.T) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	// 计数为零也可能意味着回调还未开始。用同一把锁保护执行和超时清理。
	var mu sync.Mutex
	closed := false
	defer func() {
		mu.Lock()
		defer mu.Unlock()
		closed = true
		L.Close()
	}()

	delivered := make(chan string, 1)
	RegisterEventBus(L, manager, logger, func(fn func()) {
		mu.Lock()
		defer mu.Unlock()
		if closed {
			return
		}
		fn()
		delivered <- L.GetGlobal("received").String()
	})

	var count atomic.Int32
	manager.Global().Subscribe("async.test", eventbus.EventHandlerFunc(func(context.Context, *eventbus.Event) error {
		count.Add(1)
		return nil
	}))

	require.NoError(t, L.DoString(`
		local eb = require "kratos_eventbus"
		eb.subscribe_async("async.test", function(event) received = event.data end)
	`))
	require.NoError(t, manager.Publish(context.Background(), "global", eventbus.NewEvent("async.test", "payload")))

	select {
	case payload := <-delivered:
		require.Equal(t, "payload", payload)
	case <-time.After(3 * time.Second):
		t.Fatal("Lua subscriber did not finish")
	}
	require.Eventually(t, func() bool {
		return count.Load() >= 1
	}, 3*time.Second, 20*time.Millisecond, "Go subscriber should receive the published event")
}

// TestEventBusAPI_SerializedHandler serialize 非 nil：Handle 经串行入口执行 invoke，
// 事件仍正常送达（P2 修复路径——引擎全局锁串行）。
func TestEventBusAPI_SerializedHandler(t *testing.T) {
	var entered atomic.Int32
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	serialize := func(fn func()) {
		entered.Add(1)
		fn()
	}
	RegisterEventBus(L, manager, logger, serialize)

	require.NoError(t, L.DoString(`
		local eb = require "kratos_eventbus"
		eb.subscribe("serial.test", function(event)
			-- handler 内断言拿到事件类型
			assert(event.type == "serial.test", "event type should be carried, got " .. tostring(event.type))
		end)
		eb.publish("serial.test", "data")
	`))

	// serialize 路径：publish → 同步分发 → Handle 走 serialize 包装。
	require.Eventually(t, func() bool {
		return entered.Load() >= 1
	}, 3*time.Second, 20*time.Millisecond, "serialized Handle must be entered via the serialize hook")
}

// TestEventBusAPI_HandlerErrorWrapped Lua handler 抛错 → 包装为 "lua handler error:"。
func TestEventBusAPI_HandlerErrorWrapped(t *testing.T) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	RegisterEventBus(L, manager, logger, nil)

	var handlerErr atomic.Value
	// 直接构造 LuaEventHandler 抛错（不经 publish 分发，同步可控）。
	require.NoError(t, L.DoString(`
		function thrower(event) error("boom inside lua") end
	`))
	fn := L.GetGlobal("thrower")
	luaFn, ok := fn.(*lua.LFunction)
	require.True(t, ok)

	handler := &LuaEventHandler{L: L, function: luaFn, logger: logger}
	err := handler.Handle(context.Background(), &eventbus.Event{ID: "e1", Type: "err.test"})
	require.Error(t, err)
	require.ErrorContains(t, err, "lua handler error:")
	require.ErrorContains(t, err, "boom inside lua")
	handlerErr.Store(err)

	// serialize 非 nil 时错误同样透传。
	var serializedErr error
	h2 := &LuaEventHandler{L: L, function: luaFn, logger: logger, serialize: func(fn func()) { fn() }}
	serializedErr = h2.Handle(context.Background(), &eventbus.Event{ID: "e2", Type: "err.test"})
	require.ErrorContains(t, serializedErr, "lua handler error:")
}

// TestEventBusAPI_PublishTableWithoutType 表形态 publish 缺 type → RaiseError。
func TestEventBusAPI_PublishTableWithoutType(t *testing.T) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	RegisterEventBus(L, manager, logger, nil)

	require.Error(t, L.DoString(`
		local eb = require "kratos_eventbus"
		eb.publish({data = "no type field"})
	`))
}

// TestEventBusAPI_CreateEventNilData create_event 不带 data：事件表缺 data 字段但可用。
func TestEventBusAPI_CreateEventNilData(t *testing.T) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	RegisterEventBus(L, manager, logger, nil)

	require.NoError(t, L.DoString(`
		local eb = require "kratos_eventbus"
		local ev = eb.create_event("nil.data.test")
		assert(ev.type == "nil.data.test", "type should be set")
		assert(ev.data == nil, "data should be absent for nil input")
	`))
}

// TestLuaEventHandler_ConcurrentInvoke mu 串行语义：并发 Handle 不产生竞争与交错
// （-race 下运行）。
func TestLuaEventHandler_ConcurrentInvoke(t *testing.T) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	require.NoError(t, L.DoString(`
		function collector(event)
			_G.last_seen = event.type
			return true
		end
	`))
	luaFn := L.GetGlobal("collector").(*lua.LFunction)
	handler := &LuaEventHandler{L: L, function: luaFn, logger: logger}

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			_ = handler.Handle(context.Background(), &eventbus.Event{ID: "c", Type: "conc.test"})
		}(i)
	}
	wg.Wait()
	require.NoError(t, L.DoString(`assert(_G.last_seen == "conc.test")`))
}

// --- 基准：事件分发热路径（构造事件表 + 转换 + PCall） ---

func BenchmarkLuaEventHandler_Invoke(b *testing.B) {
	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	require.NoError(b, L.DoString(`
		function noop_handler(event) return true end
	`))
	luaFn := L.GetGlobal("noop_handler").(*lua.LFunction)
	handler := &LuaEventHandler{L: L, function: luaFn, logger: logger}
	ev := eventbus.NewEvent("bench.event", map[string]any{"k": "v", "n": 42})
	ev.WithMetadata("source", "bench")

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if err := handler.Handle(context.Background(), ev); err != nil {
			b.Fatal(err)
		}
	}
}

// BenchmarkEventBus_PublishSubscribe 全链路：publish → 分发 → Lua handler。
func BenchmarkEventBus_PublishSubscribe(b *testing.B) {
	manager := eventbus.NewManager(bLogger.NopLogger())
	defer manager.Close()

	L := lua.NewState()
	defer L.Close()
	logger := bLogger.NewHelper(bLogger.NopLogger())
	RegisterEventBus(L, manager, logger, nil)
	require.NoError(b, L.DoString(`
		local eb = require "kratos_eventbus"
		eb.subscribe("bench.bus", function(event) end)
	`))

	ctx := context.Background()
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if err := manager.Publish(ctx, "global", eventbus.NewEvent("bench.bus", "x")); err != nil {
			b.Fatal(err)
		}
	}
	_ = errors.New // 保持 errors 导入（错误分支在上方 Handle 中覆盖）
}
