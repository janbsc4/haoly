// @vitest-environment node
import { assertDeployedRemindersContract } from "../scripts/validate_reminders_deployment.mjs";
import { REMINDERS_CONTRACT_VERSION, reminderRequestSchema } from "../shared/reminders";

const apiUrl = "https://lei.example/reminders";

it("pins the request fields to the contract version, so a new field means raising it", () => {
  // An older Worker rejects fields it doesn't know. Add the field here and raise the version together.
  expect({ version: REMINDERS_CONTRACT_VERSION, fields: Object.keys(reminderRequestSchema.shape) }).toEqual({
    version: 2,
    fields: ["subscription", "frequency", "timeZone", "locale", "hour"],
  });
});

it.each([REMINDERS_CONTRACT_VERSION, REMINDERS_CONTRACT_VERSION + 1])(
  "allows Pages when the live Worker serves version %i",
  async (version) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ version }));
    await expect(assertDeployedRemindersContract(apiUrl, REMINDERS_CONTRACT_VERSION, fetchMock)).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toEqual(new URL("https://lei.example/reminders/contract"));
  },
);

it.each([{ version: REMINDERS_CONTRACT_VERSION - 1 }, { version: "2" }, {}, null])(
  "blocks Pages when the live Worker serves an older contract (%j)",
  async (body) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    await expect(assertDeployedRemindersContract(apiUrl, REMINDERS_CONTRACT_VERSION, fetchMock))
      .rejects.toThrow(`Reminders contract mismatch: the site needs version ${REMINDERS_CONTRACT_VERSION} or later`);
  },
);

it("blocks Pages when the live Worker predates the contract route", async () => {
  // Older Workers answer every /reminders path without an Origin with 403.
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 403 }));
  await expect(assertDeployedRemindersContract(apiUrl, REMINDERS_CONTRACT_VERSION, fetchMock))
    .rejects.toThrow("HTTP 403. Run npm run deploy:chat before deploying Pages.");
});
