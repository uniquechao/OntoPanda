package service

import (
	"context"
	"slices"

	kr "github.com/go-kratos/kratos/v2/errors"

	authpb "go-wind-admin/api/gen/go/authentication/service/v1"
	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/application/modeling"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/middleware/auth"
)

// ModelingService exposes graph editing to platform administrators. Kratos
// checks the route policy before the service checks the effective tenant.
type ModelingService struct{ Store modeling.Store }

func modelEditor(ctx context.Context) (*authpb.UserTokenPayload, error) {
	user, err := auth.FromContext(ctx)
	if err != nil || user == nil || user.GetUserId() == 0 {
		return nil, kr.Unauthorized("UNAUTHORIZED", "请重新登录")
	}
	if user.GetTenantId() != 0 || !slices.Contains(user.GetRoles(), constants.PlatformAdminRoleCode) {
		return nil, kr.Forbidden("FORBIDDEN", "需要平台管理员权限")
	}
	return user, nil
}

func (s ModelingService) Current(ctx context.Context, _ *pb.ListModelsRequest) (*pb.ModelSnapshot, error) {
	if _, err := auth.FromContext(ctx); err != nil {
		return nil, err
	}
	return s.Store.Current(ctx)
}

func (s ModelingService) ListModels(ctx context.Context, _ *pb.ListModelsRequest) (*pb.ModelList, error) {
	if _, err := modelEditor(ctx); err != nil {
		return nil, err
	}
	return s.Store.List(ctx)
}

func (s ModelingService) ReadModel(ctx context.Context, req *pb.ReadModelRequest) (*pb.ModelSnapshot, error) {
	if _, err := modelEditor(ctx); err != nil {
		return nil, err
	}
	return s.Store.Read(ctx, req.GetId(), req.GetVersion())
}

func (s ModelingService) SaveDraft(ctx context.Context, req *pb.SaveDraftRequest) (*pb.ModelSnapshot, error) {
	actor, err := modelEditor(ctx)
	if err != nil {
		return nil, err
	}
	return s.Store.Save(ctx, req, actor.GetUserId())
}

func (s ModelingService) Publish(ctx context.Context, req *pb.PublishRequest) (*pb.ModelSnapshot, error) {
	actor, err := modelEditor(ctx)
	if err != nil {
		return nil, err
	}
	return s.Store.Publish(ctx, req, actor.GetUserId(), actor.GetUsername())
}

func (s ModelingService) InstanceGraph(ctx context.Context, req *pb.GraphQuery) (*pb.InstanceView, error) {
	if _, err := modelEditor(ctx); err != nil {
		return nil, err
	}
	return s.Store.InstanceGraph(ctx, req)
}

func (s ModelingService) SaveInstance(ctx context.Context, req *pb.SaveInstanceRequest) (*pb.InstanceView, error) {
	actor, err := modelEditor(ctx)
	if err != nil {
		return nil, err
	}
	return s.Store.SaveInstance(ctx, req, actor.GetUserId())
}

func (s ModelingService) Connect(ctx context.Context, req *pb.ConnectRequest) (*pb.InstanceView, error) {
	actor, err := modelEditor(ctx)
	if err != nil {
		return nil, err
	}
	return s.Store.Connect(ctx, req, actor.GetUserId())
}

func (s ModelingService) Disconnect(ctx context.Context, req *pb.DisconnectRequest) (*pb.InstanceView, error) {
	actor, err := modelEditor(ctx)
	if err != nil {
		return nil, err
	}
	return s.Store.Disconnect(ctx, req, actor.GetUserId())
}
