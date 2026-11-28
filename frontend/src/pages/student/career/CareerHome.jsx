import { useState } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section, StatusBadge, DataState, TableWrap } from "@/components/app/common";
import { useApi, useFetch, downloadFile, fmtDate, fmtDateTime, inr } from "@/lib/api";
import { useTools, ToolCard, PurchaseDialog } from "@/pages/student/career/tools";

const STATUS = { created: "pending", paid: "paid", failed: "failed" };
const remaining = (e) => (e.uses_total == null ? "Unlimited" : `${Math.max(e.uses_total - e.uses_used, 0)} of ${e.uses_total} left`);

function Cards({ tools }) {
  const [buy, setBuy] = useState(null);
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">{tools.data.tools.map((t) => <ToolCard key={t.tool} t={t} onBuy={setBuy} />)}</div>
      <PurchaseDialog tool={buy} razorpay={tools.data.razorpay_enabled} open={!!buy} onOpenChange={(o) => !o && setBuy(null)} onPaid={tools.reload} />
    </>
  );
}

export function CareerCards() {
  const tools = useTools();
  if (!tools.data) return null;
  return (
    <div data-testid="career-cards">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-[#0f1f4b]">Career Tools</h2>
        <Link to="/student/career" className="text-xs text-[#2563eb]" data-testid="career-cards-view-all">View all</Link>
      </div>
      <Cards tools={tools} />
    </div>
  );
}

export function CareerHome() {
  const tools = useTools();
  const hist = useFetch("/student/career/purchases");
  const active = hist.data?.entitlements.filter((e) => e.state === "active") || [];
  return (
    <div className="space-y-6">
      <PageHeader title="My Career Tools" subtitle="Use your free credits, buy access, and track what you have left."
        actions={<Button asChild variant="outline" data-testid="career-history-link"><Link to="/student/career/purchases">Purchase history</Link></Button>} />
      <DataState loading={tools.loading && !tools.data} error={tools.error}>{tools.data && <Cards tools={tools} />}</DataState>
      <Section title="Active paid access">
        <DataState loading={hist.loading} error={hist.error}>
          {active.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="career-no-entitlements">No paid access yet. Free credits are shown on the cards above.</p> : (
            <div className="divide-y rounded-lg border">
              {active.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" data-testid="career-entitlement-row">
                  <span><span className="font-medium text-[#0f1f4b]">{e.tool_name}</span><span className="block text-xs text-muted-foreground">{e.package_name} · bought {fmtDate(e.created_at)}</span></span>
                  <span className="text-right tabular-nums">{remaining(e)}<span className="block text-xs text-muted-foreground">{e.expires_at ? `Valid until ${fmtDate(e.expires_at)}` : "No expiry"}</span></span>
                </div>
              ))}
            </div>
          )}
        </DataState>
      </Section>
    </div>
  );
}

export function PurchaseHistory() {
  const api = useApi();
  const { data, loading, error } = useFetch("/student/career/purchases");
  return (
    <div className="space-y-6">
      <PageHeader title="Purchase History" subtitle="Every Career Tools payment, its status and what it unlocked." />
      <DataState loading={loading} error={error} empty={!data?.purchases.length} emptyTitle="No purchases yet" emptyText="Payments for AI Resume Builder and AI Mock Interview will appear here.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Transaction ID</TableHead><TableHead>Feature</TableHead><TableHead>Package</TableHead><TableHead>Amount paid</TableHead><TableHead>Payment date</TableHead><TableHead>Status</TableHead><TableHead>Access validity</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {data?.purchases.map((p) => (
                <TableRow key={p.id} data-testid="purchase-row">
                  <TableCell className="font-mono text-xs">{p.razorpay_payment_id || p.razorpay_order_id}</TableCell>
                  <TableCell className="font-medium">{p.tool_name}</TableCell>
                  <TableCell>{p.package_name}</TableCell>
                  <TableCell className="tabular-nums">{inr(p.total)}</TableCell>
                  <TableCell>{fmtDateTime(p.paid_at || p.created_at)}</TableCell>
                  <TableCell><StatusBadge status={STATUS[p.status] || p.status} testid="purchase-status" /></TableCell>
                  <TableCell>{p.status !== "paid" ? "—" : p.access_expires_at ? `Until ${fmtDate(p.access_expires_at)}` : "No expiry"}</TableCell>
                  <TableCell>{p.status === "paid" && <Button variant="ghost" size="sm" onClick={() => downloadFile(api, `/student/career/purchases/${p.id}/receipt`, `${p.receipt_no}.pdf`)} data-testid="purchase-receipt-button"><Download className="h-4 w-4" /> Receipt</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      {data?.entitlements.length > 0 && (
        <Section title="Access and remaining usage">
          <div className="divide-y rounded-lg border">
            {data.entitlements.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" data-testid="entitlement-row">
                <span><span className="font-medium text-[#0f1f4b]">{e.tool_name}</span><span className="block text-xs text-muted-foreground">{e.package_name}</span></span>
                <span className="flex items-center gap-3 tabular-nums">{remaining(e)} · {e.expires_at ? `until ${fmtDate(e.expires_at)}` : "no expiry"} <StatusBadge status={e.state} /></span>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
