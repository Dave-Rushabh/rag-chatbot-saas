import { SignIn } from '@clerk/nextjs';
import { SignInFrame } from '../../../../components/sign-in-frame';

export default function SignInPage() {
  return (
    <SignInFrame>
      <SignIn />
    </SignInFrame>
  );
}
