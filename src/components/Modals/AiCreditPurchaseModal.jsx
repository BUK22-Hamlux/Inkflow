import { useState } from "react";
import ModalShell from "./ModalShell";
import { AI_CREDIT_MAXIMUM, AI_CREDIT_MINIMUM, AI_CREDIT_PRICE_NAIRA } from "../../config/aiCredits";

const formatNaira = (amount) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(amount);

const AiCreditPurchaseModal = ({ onClose, onProceed, config }) => {
  const minimumCredits = config?.minimumCredits ?? AI_CREDIT_MINIMUM;
  const maximumCredits = config?.maximumCredits ?? AI_CREDIT_MAXIMUM;
  const availableCredits = config?.availableCredits ?? 0;
  const pricePerCredit = config?.pricePerCreditKobo != null
    ? config.pricePerCreditKobo / 100
    : AI_CREDIT_PRICE_NAIRA;
  const pricePerCreditKobo = config?.pricePerCreditKobo ?? Math.round(pricePerCredit * 100);
  const billingReady = config?.billingVersion == null || config.billingVersion >= 2;
  const pricingSafe = !Number.isInteger(config?.recommendedPricePerCreditKobo)
    || pricePerCreditKobo >= config.recommendedPricePerCreditKobo;
  const [creditAmount, setCreditAmount] = useState(null);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const amountValue = creditAmount ?? String(minimumCredits);
  const parsedAmount = Number(amountValue);
  const isValidAmount = billingReady && pricingSafe && Number.isInteger(parsedAmount) && parsedAmount >= minimumCredits && parsedAmount <= maximumCredits && parsedAmount <= availableCredits;
  const total = Number.isInteger(parsedAmount) && parsedAmount > 0 ? parsedAmount * pricePerCredit : 0;

  return (
    <ModalShell title="Buy Inkflow credits" onClose={onClose} width="max-w-md">
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (!isValidAmount || isSubmitting) return;
        setError("");
        setIsSubmitting(true);
        try {
          await onProceed(parsedAmount, pricePerCreditKobo);
        } catch (requestError) {
          setError(requestError.message || "Could not start the payment.");
          setIsSubmitting(false);
        }
      }}>
        <p className="mb-4 text-sm leading-6 text-text-secondary">
          Choose how many Inkflow credits you want to purchase. Each credit covers 100 weighted token units; output and thinking tokens count five times as much as input tokens.
        </p>
        <label
          htmlFor="ai-credit-amount"
          className="mb-2 block text-sm font-medium text-text-primary"
        >
          Number of Inkflow credits
        </label>
        {!isValidAmount && (
          <p className="text-xs text-red-700">
            Minimum purchase is {minimumCredits.toLocaleString()} Inkflow credits
          </p>
        )}
        <input
          id="ai-credit-amount"
          type="number"
          min={minimumCredits}
          max={Math.min(maximumCredits, availableCredits)}
          step="1"
          inputMode="numeric"
          value={amountValue}
          onChange={(event) => {
            setCreditAmount(event.target.value);
            setError("");
          }}
          className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none h-11 w-full rounded-md border border-border-input bg-editor px-3 text-base text-text-primary outline-none focus:border-accent-primary"
          required
          autoFocus
        />
        <p className="mt-2 text-xs text-text-secondary">
          1 Inkflow credit = {formatNaira(pricePerCredit)}
        </p>
        <p className="mt-1 text-xs text-text-secondary" aria-live="polite">
          {availableCredits.toLocaleString()} Inkflow credits available to purchase
        </p>
        {!billingReady && <p className="mt-1 text-xs text-red-700" role="status">Credit balances are being converted. Purchases will reopen when the update is complete.</p>}
        {!pricingSafe && <p className="mt-1 text-xs text-red-700" role="status">The credit price is being reviewed against current AI costs. Please try again later.</p>}
        {availableCredits < minimumCredits && (
          <p className="mt-1 text-xs text-text-secondary" role="status">
            There is not enough platform Inkflow credit reserve for the minimum purchase right now.
          </p>
        )}
        {parsedAmount > availableCredits && (
          <p className="mt-1 text-xs text-red-700" role="alert">
            You can purchase no more than the available {availableCredits.toLocaleString()} Inkflow credits.
          </p>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 rounded-md border border-border-toolbar bg-editor px-4 py-3">
          <span className="text-sm font-medium text-text-secondary">Total</span>
          <span
            className="text-lg font-semibold text-text-primary"
            aria-live="polite"
          >
            {formatNaira(total)}
          </span>
        </div>

        {error && (
          <p
            className="mt-3 rounded-md border border-border-input bg-accent-secondary px-3 py-2 text-sm text-text-secondary"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-h-10 rounded-md border border-border-input px-4 text-sm font-medium text-text-secondary hover:bg-accent-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={!isValidAmount || isSubmitting}
            className="min-h-10 rounded-md bg-accent-primary px-4 text-sm font-medium text-text-on-accent hover:bg-accent-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "Connecting to Paystack…" : "Proceed to payment"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

export default AiCreditPurchaseModal;
