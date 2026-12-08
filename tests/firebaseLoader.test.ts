// Each test loads the loader against fresh module mocks, so whether Firestore
// was imported, and what it was asked to do, never leaks between tests.
async function freshLoader() {
  vi.resetModules();
  const firestore = {
    imported: false,
    unsubscribe: vi.fn(),
    observeCloudProgress: vi.fn(),
    writeCloudProgressBatch: vi.fn(async () => undefined),
  };
  firestore.observeCloudProgress.mockReturnValue(firestore.unsubscribe);
  vi.doMock("../src/lib/firebaseAuth", () => ({
    observeAuth: vi.fn(() => () => undefined),
    signInWithGoogle: vi.fn(),
    signOutFromFirebase: vi.fn(),
  }));
  vi.doMock("../src/lib/firebaseClient", () => {
    firestore.imported = true;
    return {
      observeCloudProgress: firestore.observeCloudProgress,
      writeCloudProgressBatch: firestore.writeCloudProgressBatch,
    };
  });
  const { loadFirebaseClient } = await import("../src/lib/firebaseLoader");
  return { client: await loadFirebaseClient(), firestore };
}

it("loads auth for every visitor but Firestore only on the first sync call", async () => {
  const { client, firestore } = await freshLoader();
  client.observeAuth(() => undefined, () => undefined);
  expect(firestore.imported).toBe(false);

  await client.writeCloudProgressBatch("alice", {});

  expect(firestore.imported).toBe(true);
  expect(firestore.writeCloudProgressBatch).toHaveBeenCalledWith("alice", {});
});

it("subscribes to the cloud once Firestore loads and forwards the unsubscribe", async () => {
  const { client, firestore } = await freshLoader();
  const onProgress = vi.fn();
  const onError = vi.fn();

  const unsubscribe = client.observeCloudProgress("alice", onProgress, onError);
  await vi.waitFor(() =>
    expect(firestore.observeCloudProgress).toHaveBeenCalledWith("alice", onProgress, onError),
  );
  unsubscribe();

  expect(firestore.unsubscribe).toHaveBeenCalledOnce();
});

it("never subscribes when unsubscribed before Firestore finishes loading", async () => {
  const { client, firestore } = await freshLoader();

  client.observeCloudProgress("alice", vi.fn(), vi.fn())();
  await vi.waitFor(() => expect(firestore.imported).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(firestore.observeCloudProgress).not.toHaveBeenCalled();
});
