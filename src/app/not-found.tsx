import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="font-mono text-xs text-fg-subtle">404</p>
      <h1 className="mt-1 text-lg font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-fg-muted">
        This page or collection does not exist. It may have been deleted.
      </p>
      <Button asChild variant="secondary" className="mt-6">
        <Link href="/">Back to collections</Link>
      </Button>
    </div>
  );
}
