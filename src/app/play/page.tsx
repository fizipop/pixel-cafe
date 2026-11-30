import AuthGate from "@/components/AuthGate";
import CafeGame from "@/components/CafeGame";

export const metadata = { title: "Pixel Cafe — come on in" };

export default function PlayPage() {
  return (
    <AuthGate>
      <CafeGame />
    </AuthGate>
  );
}
