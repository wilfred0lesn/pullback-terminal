import Link from "next/link";
import { Boot } from "@/components/sheet/Boot";

export const metadata = { title: "Page not found · Pullback Terminal" };

export default function NotFound() {
  return (
    <Boot role="main" title="Page not found" lines={["The address does not match a sheet in the terminal."]}>
      <Link className="btn pri" href="/">
        Go to Terminal
      </Link>
    </Boot>
  );
}
