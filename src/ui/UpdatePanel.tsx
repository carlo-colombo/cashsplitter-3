import { useEffect, useRef, useState } from "preact/hooks";
import type {
  UpdateCheckResult,
  UpdateToolActions,
  UpdateToolActionsRef,
} from "../pwa/update-actions";
import { parseVersionResponse } from "../pwa/version";

declare const __APP_VERSION__: number;
const appVersion = __APP_VERSION__;

type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "ready"
  | "offline"
  | "error"
  | "applying";

const INSTALL_TIMEOUT_MS = 30_000;

export function UpdatePanel({
  actionsRef,
  onReadyChange,
  headingRef,
  hidden = false,
}: {
  actionsRef: UpdateToolActionsRef;
  onReadyChange?: (ready: boolean) => void;
  headingRef?: { current: HTMLHeadingElement | null };
  hidden?: boolean;
}) {
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [deployedVersion, setDeployedVersion] = useState<number | null>(null);
  const [readyWorker, setReadyWorker] = useState<ServiceWorker | null>(null);
  const [error, setError] = useState("");
  const [canCheck, setCanCheck] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const applying = useRef(false);
  const reloaded = useRef(false);
  const actionCallbacks = useRef<UpdateToolActions | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!("serviceWorker" in navigator)) {
      setStatus("error");
      setError("This browser does not support application updates.");
      return;
    }

    let cancelled = false;
    const watchedWorkers = new Set<ServiceWorker>();

    function markReady(worker: ServiceWorker) {
      if (cancelled || !navigator.serviceWorker.controller) return;
      setReadyWorker(worker);
      setStatus((current) => (current === "checking" ? current : "ready"));
    }

    function watchWorker(worker: ServiceWorker) {
      if (watchedWorkers.has(worker)) return;
      watchedWorkers.add(worker);
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed") markReady(worker);
      });
    }

    function onUpdateFound() {
      const worker = registration.current?.installing;
      if (worker) watchWorker(worker);
    }

    function onControllerChange() {
      if (applying.current && !reloaded.current) {
        reloaded.current = true;
        window.location.reload();
      }
    }

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, {
        scope: import.meta.env.BASE_URL,
      })
      .then((next) => {
        if (cancelled) return;
        registration.current = next;
        next.addEventListener("updatefound", onUpdateFound);
        if (next.installing) watchWorker(next.installing);
        if (next.waiting && navigator.serviceWorker.controller) {
          markReady(next.waiting);
        }
        setCanCheck(true);
      })
      .catch(() => {
        if (cancelled) return;
        setError("The offline app could not be registered.");
        setStatus("error");
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      registration.current?.removeEventListener("updatefound", onUpdateFound);
    };
  }, []);

  async function checkForUpdates(): Promise<UpdateCheckResult> {
    if (status === "checking" || status === "applying") return "busy";
    if (!navigator.onLine) {
      setError("");
      setStatus("offline");
      return "offline";
    }

    const currentRegistration = registration.current;
    if (!currentRegistration) {
      setError("The offline app is not ready to check for updates.");
      setStatus("error");
      return "not-ready";
    }

    setError("");
    setStatus("checking");
    try {
      const endpoint = new URL(
        `${import.meta.env.BASE_URL}version.json`,
        window.location.origin,
      );
      endpoint.searchParams.set("check", String(Date.now()));
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) throw new Error("Version endpoint request failed.");

      const latestVersion = parseVersionResponse(await response.json());
      setDeployedVersion(latestVersion);
      await currentRegistration.update();
      const worker = await waitForWaitingWorker(
        currentRegistration,
        currentRegistration.installing,
      );
      if (worker) {
        setReadyWorker(worker);
        setStatus("ready");
        return "update-ready";
      }
      if (latestVersion > appVersion) {
        throw new Error(
          "A newer version is deployed, but it is not ready yet.",
        );
      }
      setStatus("up-to-date");
      return "up-to-date";
    } catch {
      if (!navigator.onLine) {
        setError("");
        setStatus("offline");
        return "offline";
      } else {
        setError(
          "The update check failed. Try again when you have a connection.",
        );
        setStatus("error");
        return "error";
      }
    }
  }

  function hasReadyUpdate() {
    return Boolean(registration.current?.waiting ?? readyWorker);
  }

  function applyUpdate(): boolean {
    const worker = registration.current?.waiting ?? readyWorker;
    if (!worker) return false;
    applying.current = true;
    setError("");
    setStatus("applying");
    worker.postMessage({ type: "SKIP_WAITING" });
    window.setTimeout(() => {
      if (applying.current && !reloaded.current) {
        applying.current = false;
        setError("The update did not finish. You can try again.");
        setStatus("error");
      }
    }, INSTALL_TIMEOUT_MS);
    return true;
  }

  actionCallbacks.current = { checkForUpdates, hasReadyUpdate, applyUpdate };
  useEffect(() => {
    const actions: UpdateToolActions = {
      checkForUpdates: () =>
        actionCallbacks.current?.checkForUpdates() ??
        Promise.resolve("not-ready"),
      hasReadyUpdate: () => actionCallbacks.current?.hasReadyUpdate() ?? false,
      applyUpdate: () => actionCallbacks.current?.applyUpdate() ?? false,
    };
    actionsRef.current = actions;
    return () => {
      if (actionsRef.current === actions) actionsRef.current = null;
    };
  }, [actionsRef]);

  useEffect(() => {
    onReadyChange?.(readyWorker !== null);
  }, [readyWorker, onReadyChange]);

  const checking = status === "checking";
  const busy = checking || status === "applying";

  return (
    <section
      class="update-panel"
      aria-labelledby="updates-title"
      hidden={hidden}
    >
      <h2 id="updates-title" ref={headingRef} tabIndex={-1}>
        App updates
      </h2>
      <p class="app-version" data-app-version={appVersion}>
        Current version: v{appVersion}
      </p>
      <button
        type="button"
        onClick={() => void checkForUpdates()}
        disabled={!canCheck || busy}
      >
        Check for updates
      </button>
      {status === "checking" && <p role="status">Checking for updates…</p>}
      {status === "up-to-date" && (
        <p role="status">
          You’re up to date
          {deployedVersion === null ? "" : ` · v${deployedVersion}`}.
        </p>
      )}
      {status === "offline" && (
        <p role="status">You’re offline. Connect to check for updates.</p>
      )}
      {status === "error" && <p role="alert">{error}</p>}
      {status === "ready" && (
        <p role="status">
          Update ready{deployedVersion === null ? "" : ` · v${deployedVersion}`}
          .
        </p>
      )}
      {readyWorker && status !== "ready" && status !== "applying" && (
        <p role="status">An update is ready to apply.</p>
      )}
      {status === "applying" && <p role="status">Applying update…</p>}
      {readyWorker && (
        <button type="button" onClick={applyUpdate} disabled={busy}>
          Update now
        </button>
      )}
    </section>
  );
}

function waitForWaitingWorker(
  currentRegistration: ServiceWorkerRegistration,
  installingWorker: ServiceWorker | null,
): Promise<ServiceWorker | null> {
  if (currentRegistration.waiting && navigator.serviceWorker.controller) {
    return Promise.resolve(currentRegistration.waiting);
  }
  if (!installingWorker || !navigator.serviceWorker.controller) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const finish = (worker: ServiceWorker | null) => {
      window.clearTimeout(timeout);
      installingWorker.removeEventListener("statechange", checkState);
      resolve(worker);
    };
    const checkState = () => {
      if (
        installingWorker.state === "installed" &&
        currentRegistration.waiting &&
        navigator.serviceWorker.controller
      ) {
        finish(currentRegistration.waiting);
      } else if (installingWorker.state === "redundant") {
        finish(null);
      }
    };
    const timeout = window.setTimeout(() => finish(null), INSTALL_TIMEOUT_MS);
    installingWorker.addEventListener("statechange", checkState);
    checkState();
  });
}
