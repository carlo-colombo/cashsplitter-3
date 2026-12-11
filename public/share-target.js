const inboxDatabaseName = "cashsplitter-share-inbox";
const inboxStoreName = "pending-imports";

self.addEventListener("fetch", (event) => {
  const target = new URL("./share-target", self.registration.scope);
  if (event.request.method !== "POST" || event.request.url !== target.href) {
    return;
  }
  event.respondWith(receiveSharedFiles(event.request));
});

async function receiveSharedFiles(request) {
  try {
    const form = await request.formData();
    const files = form
      .getAll("files")
      .filter((value) => value instanceof File)
      .map((file) => ({ name: file.name, type: file.type, blob: file }));
    if (files.length === 0) {
      return shareTargetRedirect("share-error", "missing-file");
    }
    if (!files.every(isSupportedFile)) {
      return shareTargetRedirect("share-error", "unsupported-file");
    }

    const id = crypto.randomUUID();
    const database = await openInboxDatabase();
    try {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(inboxStoreName, "readwrite");
        transaction.objectStore(inboxStoreName).put({ id, files });
        transaction.oncomplete = resolve;
        transaction.onabort = () =>
          reject(transaction.error ?? new Error("Inbox write failed."));
        transaction.onerror = () =>
          reject(transaction.error ?? new Error("Inbox write failed."));
      });
    } finally {
      database.close();
    }
    return shareTargetRedirect("share-import", id);
  } catch {
    return shareTargetRedirect("share-error", "receive-failed");
  }
}

function isSupportedFile(file) {
  return (
    file.type === "application/json" ||
    file.type === "text/csv" ||
    /\.(json|csv)$/i.test(file.name)
  );
}

function openInboxDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(inboxDatabaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(inboxStoreName, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Inbox database is blocked."));
  });
}

function shareTargetRedirect(parameter, value) {
  const destination = new URL(self.registration.scope);
  destination.searchParams.set(parameter, value);
  return Response.redirect(destination, 303);
}
