import KnowledgeNetwork from '@/components/KnowledgeNetwork';
import { useState } from 'react';
import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import BrandMark from '@/components/BrandMark';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, request, signIn } from './api';
import type { Credentials } from './api';
import { startSession } from '@/stores/session';

function Brand() {
  return <div className="brand"><BrandMark size={40} />OntoPanda</div>;
}

export default function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [captcha, setCaptcha] = useState<{ captchaId: string; imageBase64: string }>();
  async function refresh() {
    try {
      setCaptcha(await request('captcha'));
    } catch {
      setError('验证码加载失败，请重新登录');
    }
  }
  async function submit(values: Credentials) {
    setError('');
    setBusy(true);
    try {
      const session = await signIn(values, captcha?.captchaId ?? '');
      startSession(session);
      const redirect = params.get('redirect') ?? '';
      navigate(/^\/(ontology|system|developer)\/[a-z-]+$/.test(redirect) ? redirect : '/', { replace: true });
    } catch (cause) {
      const required = cause instanceof ApiError && cause.reason === 'CAPTCHA_REQUIRED';
      setError(required ? '请填写验证码' : '登录失败，请检查账号、密码和租户编号');
      if (required || captcha) await refresh();
    } finally {
      setBusy(false);
    }
  }
  return <main className="login">
    <aside>
      <Brand />
      <div className="cover">
        <KnowledgeNetwork />
        <h1>企业本体中台</h1><p>从产品、物料到变更，沿关系追溯业务知识。</p>
      </div>
      <span className="caption">ONTOPANDA  /  KNOWLEDGE WORKSPACE</span>
    </aside>
    <section><div className="login-form">
      <Typography.Title level={2}>登录工作台</Typography.Title>
      <Typography.Paragraph type="secondary">使用企业账号访问组织与本体模型</Typography.Paragraph>
      <Form layout="vertical" onFinish={submit} requiredMark={false} size="large">
        <Form.Item name="tenant_code" label="租户编号"><Input placeholder="平台账号可留空" autoComplete="organization" /></Form.Item>
        <Form.Item name="username" label="账号" rules={[{ required: true, whitespace: true, message: '请输入账号' }]}>
          <Input placeholder="请输入账号" autoComplete="username" />
        </Form.Item>
        <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
          <Input.Password placeholder="请输入密码" autoComplete="current-password" />
        </Form.Item>
        {captcha && <Space><Form.Item name="captcha" label="验证码" rules={[{ required: true }]}>
          <Input autoComplete="off" /></Form.Item>
          <Button aria-label="更换验证码" onClick={refresh}><img alt="验证码" height="32" src={captcha.imageBase64}/></Button></Space>}
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <Button block type="primary" htmlType="submit" loading={busy}>登录</Button>
      </Form>
    </div></section>
  </main>;
}
