export default function HomePage() {
  return (
    <>
      <h1>A website chatbot that answers from your own documents</h1>
      <p>
        This is a portfolio project, built in stages. Today an owner can sign in with two-factor
        login, upload PDFs and ask questions about them. The chat for other websites is not built
        yet.
      </p>
      <p>
        {/* A full page load on purpose: owner pages have their own security policy. */}
        <a href="/dashboard">Open the dashboard</a>
      </p>
    </>
  );
}
