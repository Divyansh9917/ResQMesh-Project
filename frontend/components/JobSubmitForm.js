"use client";

import Link from "next/link";
import { useState } from "react";
import { createJob } from "../services/api";
import { ALLOWED_JOB_TYPES, DEFAULT_PAYLOADS } from "../services/constants";

function formatDefaultJson(type) {
  return JSON.stringify(DEFAULT_PAYLOADS[type] || {}, null, 2);
}

export default function JobSubmitForm({ onJobCreated }) {
  const [type, setType] = useState(ALLOWED_JOB_TYPES[0]);
  const [priority, setPriority] = useState(3);
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [delaySeconds, setDelaySeconds] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [payloadText, setPayloadText] = useState(() =>
    formatDefaultJson(ALLOWED_JOB_TYPES[0])
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  function handleTypeChange(nextType) {
    setType(nextType);
    setPayloadText(formatDefaultJson(nextType));
    setFeedback(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFeedback(null);

    let parsedPayload;
    try {
      parsedPayload = JSON.parse(payloadText);
    } catch {
      setFeedback({
        kind: "error",
        message: "Payload must be valid JSON.",
        details: null,
      });
      return;
    }

    if (
      parsedPayload === null ||
      typeof parsedPayload !== "object" ||
      Array.isArray(parsedPayload)
    ) {
      setFeedback({
        kind: "error",
        message: "Payload must be a plain JSON object (not an array or null).",
        details: null,
      });
      return;
    }

    const requestBody = {
      type,
      priority: Number(priority),
      maxAttempts: Number(maxAttempts),
      payload: parsedPayload,
    };

    const delayNum = Number(delaySeconds);
    if (Number.isFinite(delayNum) && delayNum > 0) {
      requestBody.scheduledAt = new Date(
        Date.now() + delayNum * 1000
      ).toISOString();
    }

    setSubmitting(true);
    try {
      const { job, idempotentReplay } = await createJob(
        requestBody,
        idempotencyKey
      );
      setFeedback({
        kind: idempotentReplay ? "replay" : "created",
        message: idempotentReplay
          ? `Idempotent replay — returned existing job: ${job?._id}`
          : `Job created: ${job?._id}`,
        jobId: job?._id || null,
      });
      if (typeof onJobCreated === "function") {
        onJobCreated(job);
      }
    } catch (err) {
      setFeedback({
        kind: "error",
        message: err.message || "Failed to submit job.",
        details: err.details || null,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-3">
        <div>
          <label
            htmlFor="job-type"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Job Type
          </label>
          <select
            id="job-type"
            value={type}
            onChange={(e) => handleTypeChange(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          >
            {ALLOWED_JOB_TYPES.map((jobType) => (
              <option key={jobType} value={jobType}>
                {jobType}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="job-priority"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Priority
            </label>
            <select
              id="job-priority"
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              <option value={1}>1 — Lowest</option>
              <option value={2}>2 — Low</option>
              <option value={3}>3 — Normal</option>
              <option value={4}>4 — High</option>
              <option value={5}>5 — Critical</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="job-max-attempts"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Max Attempts
            </label>
            <input
              id="job-max-attempts"
              type="number"
              min={1}
              max={10}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="job-delay"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Delay (seconds)
            </label>
            <input
              id="job-delay"
              type="number"
              min={0}
              step={1}
              value={delaySeconds}
              onChange={(e) => setDelaySeconds(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor="job-idempotency-key"
          className="mb-1 block text-xs font-medium text-slate-700"
        >
          Idempotency Key <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <input
          id="job-idempotency-key"
          type="text"
          maxLength={128}
          placeholder="e.g. report-2026-12-21"
          value={idempotencyKey}
          onChange={(e) => setIdempotencyKey(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
        />
      </div>

      <div>
        <label
          htmlFor="job-payload"
          className="mb-1 block text-xs font-medium text-slate-700"
        >
          Payload (JSON)
        </label>
        <textarea
          id="job-payload"
          rows={5}
          value={payloadText}
          onChange={(e) => setPayloadText(e.target.value)}
          spellCheck={false}
          className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:bg-white focus:outline-none"
        />
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-3 py-2 text-xs ${
            feedback.kind === "created"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : feedback.kind === "replay"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium break-all">{feedback.message}</span>
            {feedback.jobId && (
              <Link
                href={`/jobs/${feedback.jobId}`}
                className="underline font-semibold whitespace-nowrap"
              >
                Inspect job
              </Link>
            )}
          </div>
          {feedback.details && feedback.details.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {feedback.details.map((detail, idx) => (
                <li key={idx}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setPayloadText(formatDefaultJson(type));
            setIdempotencyKey("");
            setDelaySeconds(0);
            setFeedback(null);
          }}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Reset
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "Submitting..." : "Submit Job"}
        </button>
      </div>
    </form>
  );
}
