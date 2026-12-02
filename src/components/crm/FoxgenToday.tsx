import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Banknote,
  Check,
  Clock3,
  Megaphone,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { foxgenTodayMembersOptions, foxgenWorkspaceOptions } from "@/lib/foxgen-queries";
import { todayStore, orderCoupon } from "@/lib/foxgen-today";
import { approvalClock } from "@/lib/foxgen-workspace";
import { allowedAction, deliveryEmails, type FoxgenOrder } from "@/lib/foxgen-orders";
import { marketplaceData } from "@/lib/foxgen-marketplace";
import { customerCountryLabel, customerFullName, memberNumber } from "@/lib/foxgen-customers";
import { moneyLabel } from "@/lib/foxgen-presentation";
import { cn } from "@/lib/utils";
import { ApprovalCountdown } from "./ApprovalCountdown";
import { FoxgenStatus, FoxgenSource } from "./FoxgenStatus";
import { foxgenDate } from "./FoxgenCustomersShared";
import { FoxgenQuickDelivery } from "./FoxgenQuickDelivery";
import { FoxgenRejectOrder } from "./FoxgenRejectOrder";
import { DeliveryEmail } from "./DeliveryEmail";
import { getAnnouncements } from "@/lib/announcements.functions";

type TodayList = "review" | "delivered" | "revenue" | "customers";
const titles = {
  review: "Waiting approval",
  delivered: "Delivered today",
  revenue: "Revenue today",
  customers: "New customers",
};

export function FoxgenToday() {
  const orders = useSuspenseQuery(foxgenWorkspaceOptions);
  const members = useSuspenseQuery(foxgenTodayMembersOptions);
  const loadAnnouncements = useServerFn(getAnnouncements);
  const announcements = useQuery({
    queryKey: ["announcements", "history"],
    queryFn: () => loadAnnouncements(),
    staleTime: 60000,
  });
  const latestAnnouncement = announcements.data?.rows.find((row) => row.status === "sent");
  const [now, setNow] = useState(() => Date.now());
  const [list, setList] = useState<TodayList>("review");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(20);
  const [quickId, setQuickId] = useState<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const today = todayStore(orders.data, members.data, now);
  const cards: { key: TodayList; icon: ReactNode; value: ReactNode; hint: string }[] = [
    { key: "review", icon: <Clock3 />, value: today.review.length, hint: "Oldest first" },
    { key: "delivered", icon: <Check />, value: today.delivered.length, hint: "Completed today" },
    {
      key: "revenue",
      icon: <Banknote />,
      value: (
        <>
          <span className="block">
            ₹
            {today.revenue.INR.toLocaleString("en-IN", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
          <span className="block">
            $
            {today.revenue.USD.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </>
      ),
      hint: "Delivered Store orders",
    },
    { key: "customers", icon: <Users />, value: today.customers.length, hint: "Joined today" },
  ];
  const term = search.trim().toLowerCase();
  const orderRows = (list === "review" ? today.review : today.delivered).filter((order) => {
    const d = marketplaceData(order.data);
    return [
      order.external_id,
      order.name,
      d["order_number"],
      d["customer_external_id"],
      d["customer_name"],
      d["customer_email"],
    ].some((value) =>
      String(value ?? "")
        .toLowerCase()
        .includes(term),
    );
  });
  const customerRows = today.customers.filter((member) =>
    [
      customerFullName(member),
      member.external_id,
      ...Object.values(marketplaceData(member.data)),
    ].some((value) => typeof value === "string" && value.toLowerCase().includes(term)),
  );
  return (
    <section className="mb-6 min-w-0">
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => (
          <Button
            key={card.key}
            variant="outline"
            aria-pressed={list === card.key}
            onClick={() => {
              setList(card.key);
              setSearch("");
              setLimit(20);
            }}
            className={cn(
              "h-auto min-h-36 min-w-0 flex-col items-stretch justify-start gap-2 whitespace-normal rounded-lg bg-card p-4 text-left shadow-card",
              list === card.key && "border-primary bg-accent/40 ring-1 ring-primary",
            )}
          >
            <span className="flex items-start justify-between gap-1">
              <span className="text-sm font-bold">{titles[card.key]}</span>
              <span className="text-primary [&_svg]:size-4">{card.icon}</span>
            </span>
            <span
              className={cn(
                "figure break-all font-extrabold",
                card.key === "revenue" ? "text-xl leading-7" : "text-3xl",
              )}
            >
              {card.value}
            </span>
            <span className="mt-auto text-xs font-medium text-muted-foreground">{card.hint}</span>
          </Button>
        ))}
      </div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">{titles[list]}</h2>
        <Button
          variant="outline"
          size="icon"
          aria-label="Refresh Today"
          title="Refresh Today"
          disabled={orders.isFetching || members.isFetching}
          onClick={() => {
            void orders.refetch();
            void members.refetch();
          }}
        >
          <RefreshCw className={orders.isFetching || members.isFetching ? "animate-spin" : ""} />
        </Button>
      </div>
      {(orders.isRefetchError || members.isRefetchError) && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          Could not refresh. Showing the last received Store data.
        </p>
      )}
      {list === "revenue" && (
        <p className="mb-3 text-xs text-muted-foreground">
          ₹ and $ totals stay separate. Other currencies appear on their orders below.
        </p>
      )}
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
        <Input
          aria-label="Search Today list"
          className="h-11 pl-9"
          placeholder={
            list === "customers" ? "Name, member, Telegram or email" : "Order or customer"
          }
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(20);
          }}
        />
      </div>
      {list === "customers" ? (
        <div className="space-y-3">
          {customerRows.slice(0, limit).map((member) => (
            <Link
              key={member.external_id}
              to="/foxgen-customers/$id"
              params={{ id: member.external_id }}
              className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-card"
            >
              <span className="min-w-0">
                <span className="block break-words font-bold">{customerFullName(member)}</span>
                <span className="block break-all text-xs text-muted-foreground">
                  {memberNumber(member)}
                </span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-primary" />
            </Link>
          ))}
          {!customerRows.length && (
            <Empty text={search ? "No matching customers" : "No new customers today"} />
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {orderRows.slice(0, limit).map((order) => (
            <TodayOrder
              key={order.external_id}
              order={order}
              now={now}
              onDeliver={() => setQuickId(order.external_id)}
            />
          ))}
          {!orderRows.length && (
            <Empty
              text={
                search
                  ? "No matching orders"
                  : list === "review"
                    ? "No orders waiting for approval"
                    : "No deliveries today"
              }
            />
          )}
        </div>
      )}
      {(list === "customers" ? customerRows.length : orderRows.length) > limit && (
        <Button
          variant="outline"
          className="mt-4 w-full"
          onClick={() => setLimit((value) => value + 20)}
        >
          Load more
        </Button>
      )}
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
        <Button asChild variant="link" className="px-0">
          <Link to="/foxgen-orders">
            All Store orders <ArrowUpRight />
          </Link>
        </Button>
        <Button asChild variant="link" className="px-0">
          <Link to="/foxgen-customers">
            All customers <ArrowUpRight />
          </Link>
        </Button>
      </div>
      <div className="mt-5 rounded-lg border bg-card p-4 shadow-card" aria-label="Broadcast stats">
        <h2 className="flex items-center gap-2 font-bold">
          <Megaphone className="size-4 text-primary" />
          Broadcast stats
        </h2>
        {latestAnnouncement ? (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Last broadcast: {latestAnnouncement.sent_count} sent ·{" "}
              {latestAnnouncement.blocked_count} blocked · {latestAnnouncement.failed_count} failed
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {foxgenDate(latestAnnouncement.sent_at)}
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            {announcements.error
              ? "Broadcast stats are unavailable."
              : "No announcements sent yet."}
          </p>
        )}
        <Button asChild variant="link" className="mt-2 h-auto px-0">
          <Link to="/announcements">
            Open Announcements <ArrowUpRight />
          </Link>
        </Button>
      </div>
      <FoxgenQuickDelivery id={quickId} onClose={() => setQuickId(null)} />
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;
}

function TodayOrder({
  order,
  now,
  onDeliver,
}: {
  order: FoxgenOrder;
  now: number;
  onDeliver: () => void;
}) {
  const d = marketplaceData(order.data);
  const [rejectedVersion, setRejectedVersion] = useState<string | null>(null);
  const pendingRejection = rejectedVersion === order.source_updated_at;
  const customerId =
    typeof d["customer_external_id"] === "string" ? d["customer_external_id"] : null;
  const id = String(d["order_number"] ?? order.external_id);
  return (
    <article
      className={cn(
        "min-w-0 rounded-lg border bg-card p-4 shadow-card",
        approvalClock(order, now)?.overdue && "border-destructive/50 bg-destructive/10",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link
          to="/foxgen-orders/$id"
          params={{ id: order.external_id }}
          className="break-all font-extrabold text-primary"
        >
          {id}
        </Link>
        <span className="figure font-bold">{moneyLabel(order.amount, order.currency)}</span>
      </div>
      <p className="mt-1 break-words text-sm font-semibold">
        {String(d["product_name"] ?? order.name)}
      </p>
      {customerId ? (
        <Link
          to="/foxgen-customers/$id"
          params={{ id: customerId }}
          className="mt-1 block break-words text-sm text-primary"
        >
          {String(d["customer_name"] ?? customerId)}
        </Link>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          {String(d["customer_name"] ?? "Customer unavailable")}
        </p>
      )}
      <div className="my-3 flex flex-wrap gap-2">
        <FoxgenSource data={d} />
        <FoxgenStatus status={order.status} />
        <ApprovalCountdown order={order} />
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Coupon</dt>
          <dd className="mt-1 break-all font-semibold">
            {orderCoupon(order.data) ?? "Not provided"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Country</dt>
          <dd className="mt-1 break-words font-semibold">
            {customerCountryLabel(order.data) ?? "Not provided"}
          </dd>
        </div>
      </dl>
      <div className="mt-3">
        <DeliveryEmail emails={deliveryEmails(d)} data={d} />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {order.status === "delivered" ? "Delivered" : "Created"}{" "}
        {foxgenDate(
          typeof (order.status === "delivered"
            ? d["delivered_at"]
            : (d["created_at"] ?? d["order_created_at"])) === "string"
            ? String(
                order.status === "delivered"
                  ? d["delivered_at"]
                  : (d["created_at"] ?? d["order_created_at"]),
              )
            : null,
        )}
      </p>
      {pendingRejection && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Store confirmed rejection. Waiting for sync.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2 [&>button]:flex-1">
        {allowedAction("approve_and_deliver", order) && (
          <Button
            variant="success"
            className="h-11"
            disabled={pendingRejection}
            onClick={onDeliver}
          >
            <Check />
            Approve & Deliver
          </Button>
        )}
        <FoxgenRejectOrder
          order={order}
          disabled={pendingRejection}
          onRejected={() => setRejectedVersion(order.source_updated_at)}
        />
      </div>
    </article>
  );
}
