import { queryClient, useAuthStore, useUserStore } from '@go-wind/admin-react';
import { homeTab, useTabsStore } from './tabs';
import type { signIn } from '@/pages/ontology/api';

export function startSession({ token, user, codes }: Awaited<ReturnType<typeof signIn>>) {
  const current = useUserStore.getState();
  const profile = {
    id: String(user.id), username: user.username ?? '', realname: user.realname ?? '',
    nickname: user.realname ?? user.username ?? '', avatar: '', roles: user.roles ?? [],
    tenantId: String(user.tenantId ?? user.tenant_id ?? '0'),
  };
  current.setUserInfo(profile);
  current.setUserRoles(profile.roles);
  current.setAccessCodes(codes);
  useTabsStore.setState({ tabs: [homeTab] });
  useAuthStore.setState({ accessToken: token, userInfo: profile });
}

export function expireSession(token: string) {
  if (useAuthStore.getState().accessToken !== token) return;
  useAuthStore.getState().$reset();
  useUserStore.getState().$reset();
  useTabsStore.setState({ tabs: [homeTab] });
  queryClient.clear();
}
