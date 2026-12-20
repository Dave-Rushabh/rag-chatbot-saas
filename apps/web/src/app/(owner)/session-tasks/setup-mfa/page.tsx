import { TaskSetupMFA } from '@clerk/nextjs';
import { SignInFrame } from '../../../../components/sign-in-frame';

/** Clerk sends an owner here until two-factor login is set up. */
export default function SetupMfaPage() {
  return (
    <SignInFrame>
      <TaskSetupMFA redirectUrlComplete="/dashboard" />
    </SignInFrame>
  );
}
