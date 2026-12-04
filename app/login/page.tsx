import { AuthScreen } from "../../components/workspace/AuthScreen";
import "../../components/workspace/workspace.css";

export const metadata = { title: "Sign in · Taalpost" };

export default function LoginPage() {
  return <AuthScreen mode="login" />;
}
