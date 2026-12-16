export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6 py-12">
      <p className="mb-6 text-lg font-semibold">Practice Desk</p>
      {children}
    </main>
  );
}
