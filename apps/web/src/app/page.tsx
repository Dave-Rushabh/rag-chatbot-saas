export default function HomePage() {
  return (
    <>
      <h1>A website chatbot that answers from your own documents</h1>
      <p>
        This is a portfolio project, built in stages. Today it has sign-in with two-factor login and
        an empty owner dashboard. The chatbot itself is not built yet.
      </p>
      <p>
        {/* A full page load on purpose: owner pages have their own security policy. */}
        <a href="/dashboard">Open the dashboard</a>
      </p>
    </>
  );
}
