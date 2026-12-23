import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { eventHub } = vi.hoisted(() => ({ eventHub: vi.fn() }));

vi.mock("@azure/functions", () => ({ app: { eventHub } }));

const WEBHOOK_URL = "https://notifications.example.com/alerts";
const NOW = "2026-10-28T12:00:00.000Z";
const ALERT = {
  severity: "high",
  source: "sensor-01",
  label: "temperature",
  model_name: "synthetic-model",
  confidence: 0.9,
};

describe("processAlerts", () => {
  let handler;
  let parseAlertPayload;
  let extractSeverity;
  let validateWebhookUrl;
  let context;
  let fetchMock;

  beforeEach(async () => {
    vi.resetModules();
    eventHub.mockReset();
    vi.stubEnv("NOTIFICATION_WEBHOOK_URL", WEBHOOK_URL);
    vi.stubEnv("ALERT_SEVERITY_THRESHOLD", "high");
    vi.stubEnv("DEDUP_WINDOW_MS", "30000");
    vi.stubEnv("DIGEST_INTERVAL_MS", "300000");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

    ({
      parseAlertPayload,
      extractSeverity,
      validateWebhookUrl,
    } = await import("../../src/functions/processAlerts.js"));
    expect(eventHub).toHaveBeenCalledExactlyOnceWith(
      "processAlerts",
      expect.objectContaining({ cardinality: "many", handler: expect.any(Function) }),
    );
    handler = eventHub.mock.calls[0][1].handler;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetModules();
    eventHub.mockReset();
  });

  it("preserves JSON and Buffer alerts and rejects malformed JSON", () => {
    const json = JSON.stringify(ALERT);

    expect(parseAlertPayload(json)).toEqual(ALERT);
    expect(parseAlertPayload(Buffer.from(json))).toEqual(ALERT);
    expect(parseAlertPayload("{invalid-json")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["http://notifications.example.com/alerts", "must use HTTPS"],
    ["https://localhost/alerts", "private/internal"],
    ["https://127.0.0.1/alerts", "private/internal"],
    ["https://169.254.169.254/metadata", "private/internal"],
    ["https://[::1]/alerts", "private/internal"],
    ["https://10.0.0.1/alerts", "private/internal"],
  ])("rejects unsafe webhook URL %s", (url, reason) => {
    expect(() => validateWebhookUrl(url)).toThrow(reason);
  });

  it.each([
    [{ severity: "HIGH" }, "high"],
    [{ score: 0.95 }, "critical"],
    [{ confidence: 0.8 }, "high"],
    [{ confidence: 0.5 }, "medium"],
    [{ confidence: 0.49 }, "low"],
  ])("maps alert severity for %o", (alert, expected) => {
    expect(extractSeverity(alert)).toBe(expected);
  });

  it("skips the batch when no webhook is configured", async () => {
    vi.stubEnv("NOTIFICATION_WEBHOOK_URL", "");

    await handler([ALERT], context);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(context.error).toHaveBeenCalledExactlyOnceWith(
      "NOTIFICATION_WEBHOOK_URL is not configured, skipping batch",
    );
  });

  it("rejects a private non-HTTPS webhook before dispatch", async () => {
    vi.stubEnv("NOTIFICATION_WEBHOOK_URL", "http://127.0.0.1/alerts");

    await handler([ALERT], context);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(context.error).toHaveBeenCalledExactlyOnceWith(
      "Invalid NOTIFICATION_WEBHOOK_URL: Webhook URL must use HTTPS, got: http:",
    );
    expect(context.log).not.toHaveBeenCalled();
  });

  it("dispatches one generic webhook for duplicate high-severity alerts", async () => {
    await handler([JSON.stringify(ALERT), { ...ALERT }], context);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      WEBHOOK_URL,
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: expect.any(AbortSignal),
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      event: "edge_ai_alert",
      severity: "high",
      timestamp: NOW,
      source: ALERT.source,
      model: ALERT.model_name,
      label: ALERT.label,
      confidence: ALERT.confidence,
      details: ALERT,
    });
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 1 dispatched, 0 skipped, 1 deduplicated, 0 buffered, 0 errors",
    );
    expect(context.error).not.toHaveBeenCalled();
  });

  it.each([
    [
      "Teams",
      "https://webhook.office.com/webhookb2/example",
      (payload) => payload.attachments[0].content.type === "AdaptiveCard",
    ],
    [
      "Slack",
      "https://hooks.slack.com/services/example",
      (payload) => payload.blocks[0].type === "header",
    ],
  ])("builds a %s payload for the detected destination", async (_provider, url, matches) => {
    vi.stubEnv("NOTIFICATION_WEBHOOK_URL", url);

    await handler([ALERT], context);

    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(matches(payload)).toBe(true);
    expect(context.error).not.toHaveBeenCalled();
  });

  it("flushes medium alerts at batch end before the digest interval elapses", async () => {
    vi.stubEnv("ALERT_SEVERITY_THRESHOLD", "medium");
    const alert = { ...ALERT, severity: "medium", confidence: 0.6 };

    await handler([alert], context);

    expect(Date.now()).toBe(new Date(NOW).getTime());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(WEBHOOK_URL);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      event: "edge_ai_digest",
      severity: "medium",
      count: 1,
      timestamp: NOW,
      alerts: ["sensor-01: temperature (0.6)"],
    });
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 1 dispatched, 0 skipped, 0 deduplicated, 1 buffered, 0 errors",
    );
    expect(context.error).not.toHaveBeenCalled();
  });

  it("skips a lower-severity alert when the threshold is high", async () => {
    await handler([{ ...ALERT, severity: "medium" }], context);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(context.log).toHaveBeenCalledWith(
      "Alert severity 'medium' below threshold 'high', skipping",
    );
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 0 dispatched, 1 skipped, 0 deduplicated, 0 buffered, 0 errors",
    );
    expect(context.error).not.toHaveBeenCalled();
  });

  it("records malformed messages and continues the batch", async () => {
    await handler(["{invalid-json", ALERT], context);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(context.warn).toHaveBeenCalledWith("Skipping unparseable message");
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 1 dispatched, 1 skipped, 0 deduplicated, 0 buffered, 0 errors",
    );
  });

  it("logs low-severity alerts without dispatching", async () => {
    vi.stubEnv("ALERT_SEVERITY_THRESHOLD", "low");

    await handler([{ ...ALERT, severity: "low" }], context);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(context.log).toHaveBeenCalledWith(
      "Low-severity alert logged for dashboard (not dispatched)",
    );
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 0 dispatched, 1 skipped, 0 deduplicated, 0 buffered, 0 errors",
    );
  });

  it("retries a transient server error once and records successful dispatch", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });

    await handler([ALERT], context);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(WEBHOOK_URL);
    expect(fetchMock.mock.calls[1][0]).toBe(WEBHOOK_URL);
    expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      event: "edge_ai_alert",
      severity: "high",
      source: ALERT.source,
      label: ALERT.label,
    });
    expect(context.warn).toHaveBeenCalledExactlyOnceWith(
      "Webhook returned 503, retrying (attempt 1/2)",
    );
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 1 dispatched, 0 skipped, 0 deduplicated, 0 buffered, 0 errors",
    );
    expect(context.error).not.toHaveBeenCalled();
  });

  it("does not retry a client error", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400 });

    await handler([ALERT], context);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(context.error).toHaveBeenCalledWith("Webhook dispatch failed: HTTP 400");
    expect(context.log).toHaveBeenCalledWith(
      "Batch complete: 0 dispatched, 0 skipped, 0 deduplicated, 0 buffered, 1 errors",
    );
  });

  it("retries a network error once and records terminal failure", async () => {
    fetchMock.mockRejectedValue(new Error("connection reset"));

    await handler([ALERT], context);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(context.warn).toHaveBeenCalledExactlyOnceWith(
      "Webhook request error: connection reset, retrying",
    );
    expect(context.error).toHaveBeenCalledExactlyOnceWith(
      "Webhook dispatch error after 2 attempts: connection reset",
    );
  });
});
