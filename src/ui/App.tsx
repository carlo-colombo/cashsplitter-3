import { useEffect, useRef, useState } from "preact/hooks";
import { exportGroupBundleCommand } from "../application/group-export";
import {
  confirmGroupImportCommand,
  confirmGroupMergeCommand,
  type GroupBundlePreview,
  type GroupMergeRecordSummary,
  previewGroupBundleCommand,
} from "../application/group-import";
import {
  addMemberCommand,
  changeMemberStatusCommand,
  createGroupCommand,
  deleteGroupCommand,
} from "../application/groups";
import { previewPendingShareCommand } from "../application/pending-import";
import {
  confirmSplitwiseImportCommand,
  previewSplitwiseImportCommand,
  type SplitwiseImportPreview,
} from "../application/splitwise-import";
import {
  type ModelContextRegistrar,
  registerWebMcpTools,
} from "../application/webmcp";
import {
  formatMinorUnits,
  isLedgerRecord,
  type LedgerRecord,
  projectExpenseBalances,
  projectExpenseTotal,
} from "../domain/expenses";
import type { GroupSummary, RecordFactories } from "../domain/groups";
import type { ShareInbox } from "../pwa/share-inbox";
import type { UpdateToolActions } from "../pwa/update-actions";
import { serializeGroupBundle } from "../share/group-bundle";
import type { GroupRepository } from "../storage/groups";
import {
  APP_LICENSE,
  BLOG_URL,
  bundledLicenses,
  copyrightLine,
  developmentLicenses,
  type ThirdPartyLicense,
} from "./about";
import { avatarDataUri } from "./avatars";
import { ConfirmPanel } from "./ConfirmPanel";
import { CorrectionPanel } from "./CorrectionPanel";
import { ExpensePanel } from "./ExpensePanel";
import { type GroupStats, groupStats, type PayerStat } from "./group-stats";
import { balanceKind, memberBalanceLines } from "./member-balances";
import { formatRoute, parseRoute, type Route } from "./routes";
import { SettlementPanel } from "./SettlementPanel";
import { UpdatePanel } from "./UpdatePanel";

export function App({
  repository,
  shareInbox,
  modelContext,
}: {
  repository: GroupRepository;
  shareInbox: ShareInbox;
  modelContext?: ModelContextRegistrar;
}) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [groupTotals, setGroupTotals] = useState<Record<string, number | null>>(
    {},
  );
  const [route, setRoute] = useState<Route>(() =>
    parseRoute(window.location.hash),
  );
  const [routeMessage, setRouteMessage] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [ledgerRecords, setLedgerRecords] = useState<LedgerRecord[]>([]);
  const [ledgerGroupId, setLedgerGroupId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [createErrors, setCreateErrors] = useState<string[]>([]);
  const [memberErrors, setMemberErrors] = useState<string[]>([]);
  const [importPreview, setImportPreview] = useState<{
    source: string;
    value: GroupBundlePreview;
    pendingShareId: string | null;
  } | null>(null);
  const [importError, setImportError] = useState("");
  const [importSaving, setImportSaving] = useState(false);
  const [splitwisePreview, setSplitwisePreview] = useState<{
    source: string;
    value: SplitwiseImportPreview;
  } | null>(null);
  const [splitwiseGroupName, setSplitwiseGroupName] = useState("");
  const [splitwiseError, setSplitwiseError] = useState("");
  const [splitwiseSaving, setSplitwiseSaving] = useState(false);
  const [shareImportLoading, setShareImportLoading] = useState(false);
  const [compactWelcome, setCompactWelcome] = useState(false);
  const selectedGroup =
    route.name === "group" || route.name === "correction"
      ? groups.find((group) => group.id === route.groupId)
      : undefined;
  const selectedGroupId = selectedGroup?.id ?? null;
  const groupsHeadingRef = useRef<HTMLHeadingElement>(null);
  const groupHeadingRef = useRef<HTMLHeadingElement>(null);
  const manageHeadingRef = useRef<HTMLHeadingElement>(null);
  const settlementHeadingRef = useRef<HTMLHeadingElement>(null);
  const correctionHeadingRef = useRef<HTMLHeadingElement>(null);
  const importHeadingRef = useRef<HTMLHeadingElement>(null);
  const updatesHeadingRef = useRef<HTMLHeadingElement>(null);
  const aboutHeadingRef = useRef<HTMLHeadingElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousRouteKey = useRef<string | null>(null);
  const updateActions = useRef<UpdateToolActions | null>(null);
  const [exportConfirm, setExportConfirm] = useState<{
    mode: "download" | "share";
    contents: string;
    groupName: string;
  } | null>(null);
  const [memberStatusConfirm, setMemberStatusConfirm] = useState<{
    member: GroupSummary["members"][number];
    status: "active" | "archived";
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (route.name !== "groups") {
      setCompactWelcome(false);
      return;
    }
    let wasCompact = false;
    const updateWelcome = () => {
      const isCompact = window.scrollY > 32;
      if (isCompact !== wasCompact) {
        wasCompact = isCompact;
        setCompactWelcome(isCompact);
      }
    };
    updateWelcome();
    window.addEventListener("scroll", updateWelcome, { passive: true });
    return () => window.removeEventListener("scroll", updateWelcome);
  }, [route.name]);

  useEffect(() => {
    const handleHashChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (route.name !== "group" && route.name !== "correction") return;
    if (groups.some((group) => group.id === route.groupId)) return;
    navigate({ name: "groups" }, { replace: true });
    setRouteMessage("That group is not available. Showing all groups.");
  }, [groups, loading, route]);

  useEffect(() => {
    const key = formatRoute(route);
    if (previousRouteKey.current === key) return;
    const isFirstRender = previousRouteKey.current === null;
    previousRouteKey.current = key;
    if (isFirstRender) return;
    const headingRef =
      route.name === "correction"
        ? correctionHeadingRef
        : route.name === "group"
          ? route.section === "manage"
            ? manageHeadingRef
            : route.section === "settlement"
              ? settlementHeadingRef
              : groupHeadingRef
          : route.name === "import"
            ? importHeadingRef
            : route.name === "updates"
              ? updatesHeadingRef
              : route.name === "about"
                ? aboutHeadingRef
                : groupsHeadingRef;
    headingRef.current?.focus();
  }, [route, loading]);

  useEffect(() => {
    const title =
      route.name === "correction"
        ? "Correct expense"
        : route.name === "group"
          ? (selectedGroup?.name ?? "Group")
          : route.name === "import"
            ? "Import a group"
            : route.name === "updates"
              ? "App updates"
              : route.name === "about"
                ? "About"
                : "Your groups";
    document.title = `${title} — CashSplitter`;
    setPageTitle(title);
  }, [route, selectedGroup?.name]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!selectedGroupId) {
      setLedgerRecords([]);
      setLedgerGroupId(null);
      return;
    }
    let cancelled = false;
    repository
      .listLedgerRecords(selectedGroupId)
      .then((savedRecords) => {
        if (!cancelled) {
          setLedgerRecords(savedRecords);
          setLedgerGroupId(selectedGroupId);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSaveError(errorMessage(error, "Could not load ledger history."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [repository, selectedGroupId]);

  useEffect(() => {
    let cancelled = false;
    repository
      .listGroups()
      .then((savedGroups) => {
        if (!cancelled) {
          setGroups(savedGroups);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(errorMessage(error, "Could not load saved groups."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [repository]);

  useEffect(() => {
    if (route.name !== "groups" || groups.length === 0) return;
    let cancelled = false;
    repository
      .listAllRecords()
      .then((records) => {
        if (cancelled) return;
        const byGroup = new Map<string, LedgerRecord[]>();
        for (const record of records.filter(isLedgerRecord)) {
          const bucket = byGroup.get(record.groupId);
          if (bucket) bucket.push(record);
          else byGroup.set(record.groupId, [record]);
        }
        const totals: Record<string, number | null> = {};
        for (const group of groups) {
          const result = projectExpenseTotal(
            byGroup.get(group.id) ?? [],
            group.id,
          );
          totals[group.id] = result.success ? result.value : null;
        }
        setGroupTotals(totals);
      })
      .catch(() => {
        if (cancelled) return;
        setGroupTotals(
          Object.fromEntries(groups.map((group) => [group.id, null])),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [groups, repository, route.name]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const pendingId = url.searchParams.get("share-import");
    const shareError = url.searchParams.get("share-error");
    if (!pendingId) {
      if (shareError) {
        navigate({ name: "import" }, { replace: true });
        setImportError(
          shareError === "missing-file"
            ? "No file was received from the share sheet."
            : shareError === "unsupported-file"
              ? "That file type cannot be imported. Share a CashSplitter bundle (.json) or a Splitwise CSV."
              : "Could not receive the shared file. Choose it with the file picker instead.",
        );
        clearShareTargetRoute();
      }
      return;
    }

    let cancelled = false;
    navigate({ name: "import" }, { replace: true });
    setShareImportLoading(true);
    void previewPendingShareCommand(repository, shareInbox, pendingId)
      .then((result) => {
        if (cancelled) return;
        if (!result.success) {
          setImportError(result.errors.join(" "));
          void finishPendingShare(pendingId).catch((error: unknown) => {
            setImportError(
              `${result.errors.join(" ")} ${errorMessage(error, "Could not clear the share inbox.")}`,
            );
          });
          return;
        }
        if (result.value.kind === "splitwise") {
          setSplitwisePreview({
            source: result.value.source,
            value: result.value.preview,
          });
          setSplitwiseGroupName(result.value.preview.groupName);
          void finishPendingShare(pendingId).catch((error: unknown) => {
            setSplitwiseError(
              errorMessage(error, "Could not clear the share inbox."),
            );
          });
          return;
        }
        setImportPreview({
          source: result.value.source,
          value: result.value.preview,
          pendingShareId: pendingId,
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setImportError(
            errorMessage(error, "Could not read the shared file."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setShareImportLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repository, shareInbox]);

  useEffect(() => {
    if (!modelContext) return;
    const controller = new AbortController();
    void registerWebMcpTools(
      modelContext,
      {
        repository,
        shareInbox,
        factories: newRecordFactories,
        confirm: (message) => window.confirm(message),
        navigateHome,
        updateActions: () => updateActions.current,
      },
      controller.signal,
    );
    return () => controller.abort();
  }, [repository, shareInbox, modelContext]);

  function navigate(next: Route, options: { replace?: boolean } = {}) {
    const hash = formatRoute(next);
    setMenuOpen(false);
    setRouteMessage("");
    if (options.replace) {
      const url = new URL(window.location.href);
      url.hash = hash;
      window.history.replaceState(
        null,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    } else if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
    setRoute(next);
  }

  function navigateHome() {
    navigate({ name: "groups" });
    setSaveError("");
  }

  async function handleCreateGroup(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    setSaveError("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await createGroupCommand(
        repository,
        {
          name: String(formData.get("name") ?? ""),
          currency: String(formData.get("currency") ?? ""),
          memberNames: String(formData.get("members") ?? "").split(/\r?\n/),
        },
        newRecordFactories(),
      );
      if (!result.success) {
        setCreateErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;

      setCreateErrors([]);
      setGroups(await repository.listGroups());
      navigate({ name: "group", groupId: result.value, section: null });
      form.reset();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this group."));
    }
  }

  async function handleExportGroup(mode: "download" | "share") {
    if (!selectedGroup) return;
    setSaveError("");
    try {
      const result = await exportGroupBundleCommand(
        repository,
        selectedGroup.id,
        new Date().toISOString(),
      );
      if (!result.success) {
        setSaveError(result.errors.join(" "));
        return;
      }
      setExportConfirm({
        mode,
        contents: serializeGroupBundle(result.value),
        groupName: result.value.group.name,
      });
    } catch (error) {
      setSaveError(errorMessage(error, "Could not prepare this group bundle."));
    }
  }

  async function confirmExportGroup() {
    if (!exportConfirm) return;
    const { mode, contents, groupName } = exportConfirm;
    setExportConfirm(null);
    setSaveError("");
    try {
      if (mode === "share") {
        await shareBundle(contents, groupName);
      } else {
        downloadBundle(contents, groupName);
      }
    } catch (error) {
      setSaveError(
        mode === "share" &&
          error instanceof Error &&
          error.name === "AbortError"
          ? "Sharing was cancelled."
          : errorMessage(
              error,
              mode === "share"
                ? "Could not share this group bundle."
                : "Could not save this group bundle.",
            ),
      );
    }
  }

  async function handleImportFile(
    event: Event & { currentTarget: HTMLInputElement },
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (importPreview?.pendingShareId) {
      try {
        await finishPendingShare(importPreview.pendingShareId);
      } catch (error) {
        setImportError(errorMessage(error, "Could not clear the share inbox."));
      }
    }
    setImportPreview(null);
    setImportError("");
    setSplitwisePreview(null);
    setSplitwiseError("");
    try {
      const source = await file.text();
      const result = await previewGroupBundleCommand(repository, source);
      if (!result.success) {
        setImportError(result.errors.join(" "));
        return;
      }
      setImportPreview({
        source,
        value: result.value,
        pendingShareId: null,
      });
    } catch (error) {
      setImportError(errorMessage(error, "Could not read the selected file."));
    } finally {
      input.value = "";
    }
  }

  async function handleConfirmGroupImport() {
    if (!importPreview || importSaving) return;
    const pendingShareId = importPreview.pendingShareId;
    setImportSaving(true);
    setImportError("");
    try {
      const result =
        importPreview.value.kind === "merge"
          ? await confirmGroupMergeCommand(repository, importPreview.source)
          : await confirmGroupImportCommand(repository, importPreview.source);
      if (!result.success) {
        setImportPreview(null);
        setImportError(result.errors.join(" "));
        return;
      }
      setGroups(await repository.listGroups());
      if (importPreview.value.kind === "merge") {
        setLedgerRecords(
          await repository.listLedgerRecords(result.value.groupId),
        );
        setLedgerGroupId(result.value.groupId);
      }
      navigate({
        name: "group",
        groupId: result.value.groupId,
        section: null,
      });
      setImportPreview(null);
    } catch (error) {
      setImportPreview(null);
      setImportError(errorMessage(error, "Could not import this group."));
    } finally {
      if (pendingShareId) {
        try {
          await finishPendingShare(pendingShareId);
        } catch (error) {
          setImportError(
            errorMessage(error, "Could not clear the share inbox."),
          );
        }
      }
      setImportSaving(false);
    }
  }

  async function handleCancelGroupImport() {
    const pendingShareId = importPreview?.pendingShareId;
    setImportPreview(null);
    setImportError("");
    if (pendingShareId) {
      try {
        await finishPendingShare(pendingShareId);
      } catch (error) {
        setImportError(errorMessage(error, "Could not clear the share inbox."));
      }
    }
    if (route.name === "import") navigateHome();
  }

  async function handleSplitwiseFile(
    event: Event & { currentTarget: HTMLInputElement },
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setImportPreview(null);
    setImportError("");
    setSplitwisePreview(null);
    setSplitwiseError("");
    try {
      const source = await file.text();
      const result = await previewSplitwiseImportCommand(repository, source);
      if (!result.success) {
        setSplitwiseError(result.errors.join(" "));
        return;
      }
      setSplitwisePreview({ source, value: result.value });
      setSplitwiseGroupName(result.value.groupName);
    } catch (error) {
      setSplitwiseError(
        errorMessage(error, "Could not read the selected CSV file."),
      );
    } finally {
      input.value = "";
    }
  }

  async function handleConfirmSplitwiseImport() {
    if (!splitwisePreview || splitwiseSaving) return;
    setSplitwiseSaving(true);
    setSplitwiseError("");
    try {
      const result = await confirmSplitwiseImportCommand(
        repository,
        splitwisePreview.source,
        splitwiseGroupName,
      );
      if (!result.success) {
        setSplitwiseError(result.errors.join(" "));
        return;
      }
      setGroups(await repository.listGroups());
      setSplitwisePreview(null);
      navigate({
        name: "group",
        groupId: result.value.groupId,
        section: null,
      });
    } catch (error) {
      setSplitwiseError(
        errorMessage(error, "Could not import this Splitwise group."),
      );
    } finally {
      setSplitwiseSaving(false);
    }
  }

  function handleCancelSplitwiseImport() {
    setSplitwisePreview(null);
    setSplitwiseError("");
  }

  async function finishPendingShare(pendingId: string) {
    await shareInbox.delete(pendingId);
    const url = new URL(window.location.href);
    if (url.searchParams.get("share-import") === pendingId) {
      url.searchParams.delete("share-import");
      window.history.replaceState(
        null,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }

  function clearShareTargetRoute() {
    const url = new URL(window.location.href);
    url.searchParams.delete("share-import");
    url.searchParams.delete("share-error");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }

  async function applyMemberStatusChange() {
    if (!selectedGroup || !memberStatusConfirm) return;
    const { member, status } = memberStatusConfirm;
    setMemberStatusConfirm(null);
    setSaveError("");
    try {
      const result = await changeMemberStatusCommand(
        repository,
        selectedGroup.id,
        member.id,
        status,
        newRecordFactories(),
        () => true,
      );
      if (!result.success) {
        setMemberErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;
      setMemberErrors([]);
      setGroups(await repository.listGroups());
    } catch (error) {
      setSaveError(
        errorMessage(error, "Could not change this person's status."),
      );
    }
  }

  async function applyDeleteGroup() {
    if (!selectedGroup) return;
    setDeleting(true);
    setSaveError("");
    try {
      const result = await deleteGroupCommand(repository, selectedGroup.id);
      if (!result.success) {
        setSaveError(result.errors.join(" "));
        return;
      }
      if ("cancelled" in result) return;
      setDeleteConfirm(false);
      setGroups(await repository.listGroups());
      navigateHome();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not delete this group."));
    } finally {
      setDeleting(false);
    }
  }

  async function handleAddMember(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ) {
    event.preventDefault();
    if (!selectedGroup) {
      return;
    }

    setSaveError("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await addMemberCommand(
        repository,
        selectedGroup.id,
        String(formData.get("name") ?? ""),
        newRecordFactories(),
      );
      if (!result.success) {
        setMemberErrors(result.errors);
        return;
      }
      if ("cancelled" in result) return;

      setMemberErrors([]);
      setGroups(await repository.listGroups());
      form.reset();
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save this person."));
    }
  }

  const showingImport = route.name === "import";
  const showingManage =
    route.name === "group" &&
    route.section === "manage" &&
    selectedGroup !== undefined;
  const showingSettlement =
    route.name === "group" &&
    route.section === "settlement" &&
    selectedGroup !== undefined;
  const balances = selectedGroup
    ? projectExpenseBalances(
        ledgerGroupId === selectedGroup.id ? ledgerRecords : [],
        selectedGroup.id,
        selectedGroup.members,
      )
    : null;
  const statsRecords =
    selectedGroup && ledgerGroupId === selectedGroup.id ? ledgerRecords : [];
  const stats = selectedGroup
    ? groupStats(statsRecords, selectedGroup.id, selectedGroup.members)
    : null;
  const hasOutstandingBalances =
    balances?.success === true &&
    balances.value.some(({ balance }) => balance < 0);
  const memberBalances =
    selectedGroup && balances
      ? memberBalanceLines(
          selectedGroup.members,
          balances,
          selectedGroup.minorUnitDigits,
          selectedGroup.currency,
        )
      : null;
  const memberBalanceById = new Map(
    memberBalances?.success
      ? memberBalances.value.map(({ memberId, label }) => [memberId, label])
      : [],
  );
  const memberBalanceKindById = new Map(
    balances?.success
      ? balances.value.map(({ memberId, balance }) => [
          memberId,
          balanceKind(balance),
        ])
      : [],
  );

  return (
    <div class="app-shell">
      <header class="site-header">
        <button
          class="wordmark"
          type="button"
          aria-label="CashSplitter home"
          onClick={navigateHome}
        >
          CashSplitter
        </button>
        <button
          ref={menuButtonRef}
          class="menu-button"
          type="button"
          aria-label={updateReady ? "Menu, app update ready" : "Menu"}
          aria-expanded={menuOpen}
          aria-controls="app-menu"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span aria-hidden="true">☰</span>
          {updateReady && <span class="attention-dot" aria-hidden="true" />}
        </button>
        <nav
          id="app-menu"
          class="app-menu"
          aria-label="App menu"
          hidden={!menuOpen}
        >
          <button type="button" onClick={navigateHome}>
            Home
          </button>
          {selectedGroup && (
            <button
              type="button"
              onClick={() =>
                navigate({
                  name: "group",
                  groupId: selectedGroup.id,
                  section: "manage",
                })
              }
            >
              Manage group
            </button>
          )}
          <button type="button" onClick={() => navigate({ name: "import" })}>
            Import a group
          </button>
          <button type="button" onClick={() => navigate({ name: "updates" })}>
            App updates
            {updateReady && (
              <>
                <span class="attention-dot" aria-hidden="true" />
                <span class="visually-hidden"> (update ready)</span>
              </>
            )}
          </button>
          <button type="button" onClick={() => navigate({ name: "about" })}>
            About
          </button>
        </nav>
      </header>
      <p class="visually-hidden" aria-live="polite" aria-atomic="true">
        {pageTitle}
      </p>
      <main class="main-content">
        {route.name !== "groups" && (
          <h1 class="visually-hidden">CashSplitter</h1>
        )}
        <UpdatePanel
          actionsRef={updateActions}
          onReadyChange={setUpdateReady}
          headingRef={updatesHeadingRef}
          hidden={route.name !== "updates"}
        />
        <section
          class="workspace about"
          aria-labelledby="about-title"
          hidden={route.name !== "about"}
        >
          <h2 id="about-title" ref={aboutHeadingRef} tabIndex={-1}>
            About
          </h2>
          <p>
            CashSplitter is a private, offline-first expense ledger for trusted
            groups.
          </p>
          <p>{copyrightLine()}</p>
          <p>
            Blog:{" "}
            <a href={BLOG_URL} target="_blank" rel="noopener noreferrer">
              blog.litapp.ovh
            </a>
          </p>
          <h3>Licenses</h3>
          <p class="form-help">
            CashSplitter is released under the {APP_LICENSE} license. It is
            built with these third-party packages.
          </p>
          <LicenseList
            title="This app"
            licenses={[{ name: "CashSplitter", license: APP_LICENSE }]}
          />
          <LicenseList
            title="Bundled with the app"
            licenses={bundledLicenses}
          />
          <LicenseList
            title="Build and development tools"
            licenses={developmentLicenses}
          />
        </section>
        {route.name === "groups" && (
          <section
            class={`welcome${compactWelcome ? " welcome--compact" : ""}`}
            aria-labelledby="welcome-title"
          >
            <p class="eyebrow">PRIVATE · OFFLINE-FIRST</p>
            <h1 id="welcome-title">Shared expenses, clearly accounted for.</h1>
            <p class="welcome-copy">
              A private, offline-first ledger for trusted groups.
            </p>
          </section>
        )}

        <section
          class="workspace"
          aria-labelledby={
            showingImport
              ? "import-title"
              : showingManage
                ? "manage-title"
                : showingSettlement
                  ? "settle-up-title"
                  : route.name === "correction"
                    ? "correction-title"
                    : selectedGroup
                      ? "group-title"
                      : "groups-title"
          }
          hidden={route.name === "updates" || route.name === "about"}
        >
          {showingImport ? (
            <h2 id="import-title" ref={importHeadingRef} tabIndex={-1}>
              Import a group
            </h2>
          ) : showingManage && selectedGroup ? (
            <>
              <button
                class="secondary-button back-button"
                type="button"
                onClick={() =>
                  navigate({
                    name: "group",
                    groupId: selectedGroup.id,
                    section: null,
                  })
                }
              >
                Back to group
              </button>
              <h2 id="manage-title" ref={manageHeadingRef} tabIndex={-1}>
                Manage group
              </h2>
              <p class="group-currency">
                {selectedGroup.name} · {selectedGroup.currency}
              </p>
              <section class="group-form" aria-labelledby="group-export-title">
                <h3 id="group-export-title">Save or share this group</h3>
                <p class="form-help">
                  The bundle contains private member names and financial
                  records.
                </p>
                <button
                  type="button"
                  onClick={() => void handleExportGroup("download")}
                >
                  Save / Download bundle
                </button>
                {supportsFileSharing() && (
                  <button
                    class="secondary-button"
                    type="button"
                    onClick={() => void handleExportGroup("share")}
                  >
                    Share bundle
                  </button>
                )}
                {exportConfirm && (
                  <ConfirmPanel
                    titleId="export-confirm-title"
                    title={
                      exportConfirm.mode === "share"
                        ? "Confirm sharing"
                        : "Confirm saving"
                    }
                    confirmLabel={
                      exportConfirm.mode === "share"
                        ? "Share bundle"
                        : "Download bundle"
                    }
                    onConfirm={() => void confirmExportGroup()}
                    onCancel={() => setExportConfirm(null)}
                  >
                    <p>
                      This bundle contains private names and financial records
                      for “{exportConfirm.groupName}”.
                    </p>
                  </ConfirmPanel>
                )}
              </section>
              <section aria-labelledby="manage-people-title">
                <h3 id="manage-people-title">People</h3>
                <ul class="member-list member-list--actions">
                  {selectedGroup.members.map((member) => (
                    <li key={member.id}>
                      <span>
                        <img
                          class="avatar"
                          src={avatarDataUri("person", member.id)}
                          alt=""
                          aria-hidden="true"
                        />
                        {member.name}
                        {member.archived ? " (archived)" : ""}
                      </span>
                      <button
                        class="secondary-button"
                        type="button"
                        aria-label={`${member.archived ? "Restore" : "Archive"} ${member.name}`}
                        onClick={() =>
                          setMemberStatusConfirm({
                            member,
                            status: member.archived ? "active" : "archived",
                          })
                        }
                      >
                        {member.archived ? "Restore" : "Archive"}
                      </button>
                    </li>
                  ))}
                </ul>
                {memberStatusConfirm && (
                  <ConfirmPanel
                    titleId="member-status-confirm-title"
                    title="Confirm person status"
                    confirmLabel={
                      memberStatusConfirm.status === "archived"
                        ? "Archive person"
                        : "Restore person"
                    }
                    onConfirm={() => void applyMemberStatusChange()}
                    onCancel={() => setMemberStatusConfirm(null)}
                  >
                    <p>
                      {memberStatusConfirm.status === "archived"
                        ? "Archive"
                        : "Restore"}{" "}
                      “{memberStatusConfirm.member.name}” in “
                      {selectedGroup.name}”?
                    </p>
                  </ConfirmPanel>
                )}
                <form class="group-form" onSubmit={handleAddMember}>
                  <label for="new-member-name">Add a person</label>
                  <input
                    id="new-member-name"
                    name="name"
                    autoComplete="off"
                    required
                  />
                  <button type="submit">Add person</button>
                  <ValidationMessages messages={memberErrors} />
                </form>
              </section>
              <section aria-labelledby="manage-danger-title">
                <h3 id="manage-danger-title">Delete this group</h3>
                {ledgerGroupId === selectedGroup.id ? (
                  deleteConfirm ? (
                    <ConfirmPanel
                      titleId="delete-group-confirm-title"
                      title="Delete this group?"
                      confirmLabel="Delete group"
                      busy={deleting}
                      onConfirm={() => void applyDeleteGroup()}
                      onCancel={() => setDeleteConfirm(false)}
                    >
                      <p>
                        Deleting “{selectedGroup.name}” removes its people and
                        its whole ledger history from this device. There is no
                        undo; an exported bundle is the only copy afterwards.
                      </p>
                      <button
                        class="secondary-button"
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleExportGroup("download")}
                      >
                        Export bundle first
                      </button>
                    </ConfirmPanel>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                    >
                      Delete group
                    </button>
                  )
                ) : (
                  <p class="form-help">
                    Deleting is unavailable until this group's records load.
                  </p>
                )}
              </section>
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
            </>
          ) : showingSettlement && selectedGroup ? (
            <>
              <button
                class="secondary-button back-button"
                type="button"
                onClick={() =>
                  navigate({
                    name: "group",
                    groupId: selectedGroup.id,
                    section: null,
                  })
                }
              >
                Back to group
              </button>
              <h2 id="settle-up-title" ref={settlementHeadingRef} tabIndex={-1}>
                Settle up
              </h2>
              <p class="group-currency">
                {selectedGroup.name} · {selectedGroup.currency}
              </p>
              <SettlementPanel
                key={selectedGroup.id}
                group={selectedGroup}
                ledgerRecords={
                  ledgerGroupId === selectedGroup.id ? ledgerRecords : []
                }
                repository={repository}
                onPosted={async () => {
                  const savedRecords = await repository.listLedgerRecords(
                    selectedGroup.id,
                  );
                  setLedgerRecords(savedRecords);
                  setLedgerGroupId(selectedGroup.id);
                  navigate({
                    name: "group",
                    groupId: selectedGroup.id,
                    section: null,
                  });
                }}
              />
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
            </>
          ) : route.name === "correction" && selectedGroup ? (
            <>
              <button
                class="secondary-button back-button"
                type="button"
                onClick={() =>
                  navigate({
                    name: "group",
                    groupId: selectedGroup.id,
                    section: null,
                  })
                }
              >
                Back to group
              </button>
              <h2
                id="correction-title"
                ref={correctionHeadingRef}
                tabIndex={-1}
              >
                Correct expense
              </h2>
              <p class="group-currency">
                {selectedGroup.name} · {selectedGroup.currency}
              </p>
              {ledgerGroupId === selectedGroup.id ? (
                <CorrectionPanel
                  key={`${selectedGroup.id}:${route.expenseId}`}
                  group={selectedGroup}
                  expenseId={route.expenseId}
                  ledgerRecords={ledgerRecords}
                  repository={repository}
                  onCorrected={async () => {
                    const savedRecords = await repository.listLedgerRecords(
                      selectedGroup.id,
                    );
                    setLedgerRecords(savedRecords);
                    setLedgerGroupId(selectedGroup.id);
                    navigate({
                      name: "group",
                      groupId: selectedGroup.id,
                      section: null,
                    });
                  }}
                  onCancel={() =>
                    navigate({
                      name: "group",
                      groupId: selectedGroup.id,
                      section: null,
                    })
                  }
                />
              ) : (
                <p role="status">Loading ledger history…</p>
              )}
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
            </>
          ) : selectedGroup ? (
            <>
              <button
                class="secondary-button back-button"
                type="button"
                onClick={navigateHome}
              >
                Back to groups
              </button>
              <img
                class="avatar avatar--group-hero"
                src={avatarDataUri("group", selectedGroup.id)}
                alt=""
                aria-hidden="true"
              />
              <h2 id="group-title" ref={groupHeadingRef} tabIndex={-1}>
                {selectedGroup.name}
              </h2>
              <p class="group-currency">Currency: {selectedGroup.currency}</p>
              <section aria-labelledby="people-title">
                <h3 id="people-title">People</h3>
                <ul class="member-list member-balance-list">
                  {selectedGroup.members.map((member) => (
                    <li key={member.id}>
                      <span>
                        <img
                          class="avatar"
                          src={avatarDataUri("person", member.id)}
                          alt=""
                          aria-hidden="true"
                        />
                        {member.name}
                        {member.archived ? " (archived)" : ""}
                      </span>
                      {memberBalanceById.get(member.id) && (
                        <span
                          class={`member-balance member-balance--${memberBalanceKindById.get(member.id) ?? "settled"}`}
                        >
                          {" "}
                          {memberBalanceById.get(member.id)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {memberBalances && !memberBalances.success && (
                  <ValidationMessages messages={memberBalances.errors} />
                )}
              </section>
              <section aria-labelledby="settle-up-entry-title">
                <h3 id="settle-up-entry-title">Settle up</h3>
                {hasOutstandingBalances ? (
                  <button
                    type="button"
                    onClick={() =>
                      navigate({
                        name: "group",
                        groupId: selectedGroup.id,
                        section: "settlement",
                      })
                    }
                  >
                    Settle up
                  </button>
                ) : (
                  <p class="empty-state">No outstanding balances to settle.</p>
                )}
              </section>
              <ExpensePanel
                key={selectedGroup.id}
                group={selectedGroup}
                ledgerRecords={
                  ledgerGroupId === selectedGroup.id ? ledgerRecords : []
                }
                repository={repository}
                onPosted={async () => {
                  const savedRecords = await repository.listLedgerRecords(
                    selectedGroup.id,
                  );
                  setLedgerRecords(savedRecords);
                  setLedgerGroupId(selectedGroup.id);
                }}
                onCorrect={(expenseId) =>
                  navigate({
                    name: "correction",
                    groupId: selectedGroup.id,
                    expenseId,
                  })
                }
              />
              <section aria-labelledby="group-stats-title">
                <h3 id="group-stats-title">Stats</h3>
                {stats?.success ? (
                  statsRecords.length === 0 ? (
                    <p class="empty-state">No expenses or settlements yet.</p>
                  ) : (
                    <GroupStatsList
                      stats={stats.value}
                      minorUnitDigits={selectedGroup.minorUnitDigits}
                      currency={selectedGroup.currency}
                    />
                  )
                ) : stats ? (
                  <>
                    <p class="empty-state">Stats unavailable.</p>
                    <ValidationMessages messages={stats.errors} />
                  </>
                ) : null}
              </section>
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
            </>
          ) : (
            <>
              <h2 id="groups-title" ref={groupsHeadingRef} tabIndex={-1}>
                Your groups
              </h2>
              {routeMessage && (
                <p class="error-message" role="alert">
                  {routeMessage}
                </p>
              )}
              {loading && <p role="status">Loading saved groups…</p>}
              {loadError && (
                <p class="error-message" role="alert">
                  {loadError}
                </p>
              )}
              {saveError && (
                <p class="error-message" role="alert">
                  {saveError}
                </p>
              )}
              {!loading && groups.length === 0 && (
                <p class="empty-state">
                  No groups saved yet. Create one below.
                </p>
              )}
              {groups.length > 0 && (
                <ul class="group-list">
                  {groups.map((group) => {
                    const activeCount = group.members.filter(
                      ({ archived }) => !archived,
                    ).length;
                    const activePeople =
                      activeCount === 1 ? "active person" : "active people";
                    const total = groupTotalLabel(
                      groupTotals[group.id],
                      group.minorUnitDigits,
                      group.currency,
                    );
                    return (
                      <li key={group.id}>
                        <button
                          class="group-button"
                          type="button"
                          onClick={() => {
                            navigate({
                              name: "group",
                              groupId: group.id,
                              section: null,
                            });
                            setSaveError("");
                          }}
                        >
                          <img
                            class="avatar group-avatar"
                            src={avatarDataUri("group", group.id)}
                            alt=""
                            aria-hidden="true"
                          />
                          <span class="group-info">
                            <strong>{group.name}</strong>
                            <span>
                              {group.currency} · {activeCount} {activePeople}
                            </span>
                            <span class="group-total">{total}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <form class="group-form" onSubmit={handleCreateGroup}>
                <h3>Create a group</h3>
                <label for="group-name">Group name</label>
                <input
                  id="group-name"
                  name="name"
                  autoComplete="off"
                  required
                />
                <label for="group-currency">Currency code (ISO 4217)</label>
                <input
                  id="group-currency"
                  name="currency"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  maxLength={3}
                  defaultValue="EUR"
                  required
                />
                <label for="group-members">People, one name per line</label>
                <textarea id="group-members" name="members" rows={4} required />
                <button type="submit">Create group</button>
                <ValidationMessages messages={createErrors} />
              </form>
            </>
          )}
          {(showingImport || showingManage) && (
            <section class="group-form" aria-labelledby="group-import-title">
              <h3 id="group-import-title">Import or merge a group</h3>
              <p class="form-help">
                Choose a CashSplitter bundle. It is untrusted; review the
                preview before importing or merging.
              </p>
              <label for="group-import-file">Group bundle file</label>
              {shareImportLoading && (
                <p role="status">Validating shared file…</p>
              )}
              <input
                id="group-import-file"
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
              />
              {importError && (
                <p class="error-message" role="alert">
                  {importError}
                </p>
              )}
              {importPreview && (
                <section
                  class="share-preview"
                  aria-labelledby="group-import-preview-title"
                >
                  <h4 id="group-import-preview-title">
                    {importPreview.value.kind === "merge"
                      ? "Merge preview"
                      : "Import preview"}
                  </h4>
                  <p>
                    {importPreview.value.value.groupName} ·{" "}
                    {importPreview.value.value.currency}
                  </p>
                  {importPreview.value.kind === "import" ? (
                    <>
                      <p>
                        {importPreview.value.value.people.length} people ·{" "}
                        {importPreview.value.value.records.length} records
                      </p>
                      <strong>People</strong>
                      <ul>
                        {importPreview.value.value.people.map((person) => (
                          <li key={person.id}>{person.name}</li>
                        ))}
                      </ul>
                      <strong>Records</strong>
                      <ul>
                        {importPreview.value.value.records.map((record) => (
                          <li key={record.id}>{record.summary}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <>
                      <p>
                        {importPreview.value.value.additions.length} to add ·{" "}
                        {importPreview.value.value.duplicates.length} identical
                        duplicates ·{" "}
                        {importPreview.value.value.conflicts.length}{" "}
                        {importPreview.value.value.conflicts.length === 1
                          ? "conflict"
                          : "conflicts"}
                      </p>
                      <MergePreviewRecords
                        title="Records to add"
                        records={importPreview.value.value.additions}
                      />
                      <MergePreviewRecords
                        title="Identical records to skip"
                        records={importPreview.value.value.duplicates}
                      />
                      {importPreview.value.value.conflicts.length > 0 && (
                        <>
                          <strong>Conflicts — merge blocked</strong>
                          <ul>
                            {importPreview.value.value.conflicts.map(
                              (conflict) => (
                                <li key={`${conflict.id}:${conflict.reason}`}>
                                  {conflict.id} · {conflict.type} ·{" "}
                                  {conflict.reason}
                                </li>
                              ),
                            )}
                          </ul>
                        </>
                      )}
                    </>
                  )}
                  <p class="form-help">
                    Confirm only if you trust this group file. No records are
                    written until you confirm.
                  </p>
                  <button
                    type="button"
                    disabled={
                      importSaving ||
                      (importPreview.value.kind === "merge" &&
                        importPreview.value.value.conflicts.length > 0)
                    }
                    onClick={() => void handleConfirmGroupImport()}
                  >
                    {importSaving
                      ? "Saving…"
                      : importPreview.value.kind === "merge"
                        ? "Confirm merge"
                        : "Confirm import"}
                  </button>
                  <button
                    class="secondary-button"
                    type="button"
                    disabled={importSaving}
                    onClick={handleCancelGroupImport}
                  >
                    {importPreview.value.kind === "merge"
                      ? "Cancel merge"
                      : "Cancel import"}
                  </button>
                </section>
              )}
            </section>
          )}
          {(showingImport || showingManage) && (
            <section
              class="group-form"
              aria-labelledby="splitwise-import-title"
            >
              <h3 id="splitwise-import-title">Import from Splitwise</h3>
              <p class="form-help">
                Choose a Splitwise CSV export. It is untrusted; review the
                preview before importing.
              </p>
              <label for="splitwise-import-file">Splitwise CSV file</label>
              <input
                id="splitwise-import-file"
                type="file"
                accept=".csv,text/csv"
                onChange={handleSplitwiseFile}
              />
              {splitwiseError && (
                <p class="error-message" role="alert">
                  {splitwiseError}
                </p>
              )}
              {splitwisePreview && (
                <section
                  class="share-preview"
                  aria-labelledby="splitwise-import-preview-title"
                >
                  <h4 id="splitwise-import-preview-title">
                    Splitwise import preview
                  </h4>
                  <label for="splitwise-group-name">Group name</label>
                  <input
                    id="splitwise-group-name"
                    value={splitwiseGroupName}
                    onInput={(event) =>
                      setSplitwiseGroupName(event.currentTarget.value)
                    }
                  />
                  <p>
                    {splitwisePreview.value.members.length} people ·{" "}
                    {splitwisePreview.value.expenses.length} expenses ·{" "}
                    {splitwisePreview.value.settlements.length} settlements
                  </p>
                  <strong>People</strong>
                  <ul>
                    {splitwisePreview.value.members.map((person) => (
                      <li key={person.id}>{person.name}</li>
                    ))}
                  </ul>
                  {splitwisePreview.value.expenses.length > 0 && (
                    <>
                      <strong>Expenses</strong>
                      <ul>
                        {splitwisePreview.value.expenses.map((record) => (
                          <li key={record.id}>{record.summary}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {splitwisePreview.value.settlements.length > 0 && (
                    <>
                      <strong>Settlements</strong>
                      <ul>
                        {splitwisePreview.value.settlements.map((record) => (
                          <li key={record.id}>{record.summary}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  <strong>Resulting balances</strong>
                  <ul>
                    {splitwisePreview.value.balances.map((balance) => (
                      <li key={balance.memberId}>
                        {balance.name} {balance.label}
                      </li>
                    ))}
                  </ul>
                  <p class="form-help">
                    No records are written until you confirm.
                  </p>
                  <button
                    type="button"
                    disabled={splitwiseSaving}
                    onClick={() => void handleConfirmSplitwiseImport()}
                  >
                    {splitwiseSaving ? "Saving…" : "Confirm Splitwise import"}
                  </button>
                  <button
                    class="secondary-button"
                    type="button"
                    disabled={splitwiseSaving}
                    onClick={handleCancelSplitwiseImport}
                  >
                    Cancel Splitwise import
                  </button>
                </section>
              )}
            </section>
          )}
        </section>
      </main>
      <footer class="site-footer">
        <p>No account or cloud sync.</p>
        <p>{copyrightLine()}</p>
        <p>
          <a href={BLOG_URL} target="_blank" rel="noopener noreferrer">
            blog.litapp.ovh
          </a>
        </p>
      </footer>
    </div>
  );
}

function MergePreviewRecords({
  title,
  records,
}: {
  title: string;
  records: GroupMergeRecordSummary[];
}) {
  return (
    <>
      <strong>{title}</strong>
      <ul>
        {records.map((record) => (
          <li key={record.id}>{record.summary}</li>
        ))}
      </ul>
    </>
  );
}

function LicenseList({
  title,
  licenses,
}: {
  title: string;
  licenses: ThirdPartyLicense[];
}) {
  return (
    <section aria-label={title}>
      <h4>{title}</h4>
      <ul class="license-list">
        {licenses.map(({ name, license }) => (
          <li key={name}>
            {name} · {license}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ValidationMessages({ messages }: { messages: string[] }) {
  if (messages.length === 0) {
    return null;
  }

  return (
    <ul class="error-list" role="alert">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

function GroupStatsList({
  stats,
  minorUnitDigits,
  currency,
}: {
  stats: GroupStats;
  minorUnitDigits: number;
  currency: string;
}) {
  const money = (amount: number) =>
    formatMinorUnits(amount, minorUnitDigits, currency);
  const payer = (entry: PayerStat | null) =>
    entry ? `${entry.name} · ${money(entry.amount)}` : "None";
  return (
    <dl class="group-stats">
      <dt>Total expenses</dt>
      <dd>{money(stats.expenseTotal)}</dd>
      <dt>Expense entries</dt>
      <dd>{stats.expenseCount}</dd>
      <dt>Total settled</dt>
      <dd>{money(stats.settlementTotal)}</dd>
      <dt>Settlements</dt>
      <dd>{stats.settlementCount}</dd>
      <dt>Biggest payer</dt>
      <dd>{payer(stats.biggestPayer)}</dd>
      <dt>Smallest payer</dt>
      <dd>{payer(stats.smallestPayer)}</dd>
      <dt>Outstanding debits</dt>
      <dd>{money(stats.outstandingDebits)}</dd>
      <dt>Outstanding credits</dt>
      <dd>{money(stats.outstandingCredits)}</dd>
      <dt>Average expense</dt>
      <dd>{money(stats.averageExpense)}</dd>
    </dl>
  );
}

function groupTotalLabel(
  total: number | null | undefined,
  minorUnitDigits: number,
  currency: string,
): string {
  if (total === undefined) return "…";
  if (total === null) return "Total unavailable";
  return formatMinorUnits(total, minorUnitDigits, currency);
}

function newRecordFactories(): RecordFactories {
  return {
    createId: () => crypto.randomUUID(),
    now: () => new Date().toISOString(),
  };
}

function supportsFileSharing(): boolean {
  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    return false;
  }
  try {
    const file = new File([], "cashsplitter.json", {
      type: "application/json",
    });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

function downloadBundle(contents: string, groupName: string): void {
  const file = new Blob([contents], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cashsplitter-${fileNamePart(groupName)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareBundle(contents: string, groupName: string): Promise<void> {
  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    throw new Error("File sharing is not available in this browser.");
  }
  const file = new File(
    [contents],
    `cashsplitter-${fileNamePart(groupName)}.json`,
    {
      type: "application/json",
    },
  );
  if (!navigator.canShare({ files: [file] })) {
    throw new Error("This browser cannot share a group bundle file.");
  }
  await navigator.share({ files: [file], title: `${groupName} bundle` });
}

function fileNamePart(groupName: string): string {
  return (
    groupName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "group"
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
