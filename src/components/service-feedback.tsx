"use client";
import { useState } from "react";
import { Star } from "lucide-react";
import { api } from "@/lib/api-client";
import type { AppointmentDetail } from "@/lib/contract";
import { formatDate } from "@/lib/time";
import { useAction } from "./job";

const Stars = ({ n }: { n: number }) => (
  <span aria-hidden className="inline-flex gap-0.5">
    {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={20} className={i <= n ? "fill-ink text-ink" : "text-ink-2"} />)}
  </span>
);

export function FeedbackView({ feedback }: { feedback: NonNullable<AppointmentDetail["feedback"]> }) {
  return (
    <div className="border border-rule bg-panel p-4">
      <p className="flex flex-wrap items-center gap-2 font-semibold"><Stars n={feedback.rating} /> Rated {feedback.rating} out of 5</p>
      {feedback.comment && <p className="mt-2">{feedback.comment}</p>}
      <p className="mt-1 text-sm text-ink-2">Sent {formatDate(feedback.at)}</p>
    </div>
  );
}

export function FeedbackForm({ id, onSaved }: { id: string; onSaved: (a: AppointmentDetail) => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const { busy, run, feedback } = useAction(onSaved, () => {});
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.addFeedback(id, { rating, comment: comment.trim() || undefined }), "Thank you. Your feedback was sent."); }}>
      <fieldset>
        <legend className="text-sm font-semibold">How was this service? (1 poor, 5 excellent)</legend>
        <div className="mt-1 flex gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="flex size-11 cursor-pointer items-center justify-center border border-ink bg-panel font-semibold has-checked:bg-ink has-checked:text-lime has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
              <input type="radio" name="rating" value={n} className="sr-only" checked={rating === n} onChange={() => setRating(n)} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-semibold">Comment (optional)
        <textarea className="field mt-1 py-2 font-normal" rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <button className="btn btn-ink" disabled={busy || !rating}>{busy ? "Sending…" : "Send feedback"}</button>
      {feedback}
    </form>
  );
}
