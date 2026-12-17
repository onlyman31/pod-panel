"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loadShippingRates, payOrder, type RatesResult } from "../actions";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

type Rate = Extract<RatesResult, { ok: true }>["rates"][number];

export function PayBox({ orderId, productCost }: { orderId: string; productCost: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [pick, setPick] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const open = () =>
    start(async () => {
      setError(null);
      const r = await loadShippingRates(orderId);
      if (!r.ok) return setError(r.error);
      setRates(r.rates);
      setBalance(r.balance);
      setPick(0);
    });

  const rate = rates?.[pick];
  const total = rate ? (productCost ?? 0) + rate.totalAmount : 0;
  const notEnough = balance != null && rate != null && total > balance;

  const pay = () =>
    start(async () => {
      if (!rate) return;
      setError(null);
      const r = await payOrder(orderId, { carrierCode: rate.carrierCode, serviceCode: rate.serviceCode, packageType: rate.packageType });
      if (!r.ok) {
        setConfirm(false);
        return setError(r.error ?? "Ödeme yapılamadı.");
      }
      setDone(true);
      router.refresh();
    });

  if (done) {
    return <div className="mt-2 rounded-lg bg-ok-bg px-3 py-2 text-xs font-semibold text-ok">Ödendi, üretime gönderildi.</div>;
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line bg-[#fafbfc] p-3 text-xs">
      {!rates ? (
        <button
          type="button"
          onClick={open}
          disabled={pending}
          className="h-10 cursor-pointer self-start rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
        >
          {pending ? "Kargo seçenekleri alınıyor…" : "Kargo seç ve öde"}
        </button>
      ) : (
        <>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-semibold text-ink">Kargo seçeneği (en ucuz seçili)</legend>
            {rates.map((r, i) => (
              <label key={`${r.carrierCode}-${r.serviceCode}-${i}`} className="flex cursor-pointer items-center gap-2 py-0.5">
                <input
                  type="radio"
                  name={`rate-${orderId}`}
                  checked={pick === i}
                  onChange={() => {
                    setPick(i);
                    setConfirm(false);
                  }}
                />
                <span className="font-semibold">{usd.format(r.totalAmount)}</span>
                <span className="text-muted">
                  {r.carrierCode?.toUpperCase()} · {r.serviceCode}
                  {r.deliveryDays != null && ` · ~${r.deliveryDays} gün`}
                  {r.trackable ? " · takipli" : " · takipsiz"}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="text-muted">
            Ürün {usd.format(productCost ?? 0)} + kargo {usd.format(rate?.totalAmount ?? 0)} ={" "}
            <strong className="text-ink">{usd.format(total)}</strong>
            {balance != null && <> · Bakiye {usd.format(balance)}</>}
          </div>
          {notEnough && (
            <div className="font-semibold text-warn">Bakiye yetmiyor. Önce Podbul cüzdanına bakiye yükle.</div>
          )}
          {!confirm ? (
            <button
              type="button"
              onClick={() => setConfirm(true)}
              disabled={pending || notEnough}
              className="h-10 cursor-pointer self-start rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
            >
              Öde: {usd.format(total)}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">{usd.format(total)} cüzdandan düşülecek. Emin misin?</span>
              <button
                type="button"
                onClick={pay}
                disabled={pending}
                className="h-10 cursor-pointer rounded-lg bg-ok px-4 text-sm font-semibold text-white disabled:opacity-60"
              >
                {pending ? "Ödeniyor…" : "Evet, öde"}
              </button>
              <button
                type="button"
                onClick={() => setConfirm(false)}
                disabled={pending}
                className="h-10 cursor-pointer rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold"
              >
                Vazgeç
              </button>
            </div>
          )}
        </>
      )}
      {error && <div role="alert" className="font-semibold text-warn">{error}</div>}
    </div>
  );
}
