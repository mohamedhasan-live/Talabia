import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
const CLOSED = /^\/(signup|forgot-password|auth|bootstrap|register|invite|platform|about|theming|admin\/(companies|structure|branches|brands|users|roles|supervision|theming))(\/|$)/;
export function TalabiaGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  if (pathname === '/login') return <p style={{ padding: 32, textAlign: 'center' }}>سجّل الدخول في طلبية ليظهر هذا القسم.</p>;
  if (CLOSED.test(pathname)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
