/**
 * The red line that sits directly under the field it belongs to.
 *
 * Long-form validation used to funnel every problem into a single banner that,
 * on most wizard steps, rendered below the entire form - so pressing "Save and
 * continue" looked like it had done nothing. Anchoring the message to the field
 * removes the guesswork.
 *
 * `data-field-error` is the hook callers use to scroll the first failure into
 * view (`document.querySelector("[data-field-error]")`), so keep it on the
 * rendered element.
 */
export default function FieldError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" data-field-error className="mt-1.5 text-xs font-semibold text-red-600">
      {message}
    </p>
  );
}
