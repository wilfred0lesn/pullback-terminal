import { Suspense, ViewTransition, type ReactNode } from "react";

/** Siden glider ind, når man skifter side, og ventebilledet toner væk, når tallene er klar. Uden støtte i browseren skifter den bare. */
export function PageFrame({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <ViewTransition exit="page-out" default="none">
          {fallback}
        </ViewTransition>
      }
    >
      <ViewTransition enter="page-in" exit="page-out" default="none">
        {children}
      </ViewTransition>
    </Suspense>
  );
}
