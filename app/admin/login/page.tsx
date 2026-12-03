import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="admin-login">
      <span className="ad-brand-mark admin-login-mark" aria-hidden>
        NN
      </span>
      <p className="admin-kicker">Neon Night</p>
      <h1>Tickets admin</h1>
      <p className="admin-login-sub">Sign in with your admin, door or owner password.</p>
      <LoginForm />
    </main>
  );
}
