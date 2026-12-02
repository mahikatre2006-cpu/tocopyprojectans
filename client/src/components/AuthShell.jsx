/**
 * The frame of the log-in and register pages: a big headline and a short line on one side, the form
 * in a white card on the other. (On a phone they simply stack.)
 */
export function AuthShell({ title, intro, children, below }) {
  return (
    <main id="main-content" tabIndex={-1} className="auth">
      <section className="auth-hero">
        <h1>{title}</h1>
        <p>{intro}</p>
      </section>
      <div className="pg-card auth-card">
        {children}
        {below && <p className="auth-below">{below}</p>}
      </div>
    </main>
  );
}
