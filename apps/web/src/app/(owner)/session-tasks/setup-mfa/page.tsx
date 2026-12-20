import { TaskSetupMFA } from '@clerk/nextjs';

/** Clerk sends an owner here until two-factor login is set up. */
export default function SetupMfaPage() {
  return <TaskSetupMFA redirectUrlComplete="/dashboard" />;
}
