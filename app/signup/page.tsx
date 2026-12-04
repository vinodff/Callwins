import { AuthScreen } from "../../components/workspace/AuthScreen";
import "../../components/workspace/workspace.css";

export const metadata = { title: "Create your workspace · Taalpost" };

export default function SignupPage() {
  return <AuthScreen mode="signup" />;
}
