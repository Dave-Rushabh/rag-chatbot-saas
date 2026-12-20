import { SignUp } from '@clerk/nextjs';
import { SignInFrame } from '../../../../components/sign-in-frame';

export default function SignUpPage() {
  return (
    <SignInFrame>
      <SignUp />
    </SignInFrame>
  );
}
