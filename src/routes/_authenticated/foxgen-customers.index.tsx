import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { RefreshCw, Search, Users } from "lucide-react";
import { PageHeader } from "@/components/crm/PageHeader";
import {
  FoxgenCustomersError,
  FoxgenCustomersSkeleton,
  foxgenDate,
} from "@/components/crm/FoxgenCustomersShared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  customerCountryLabel,
  customerFullName,
  FoxgenCustomerSearch,
  memberNumber,
  walletBalance,
} from "@/lib/foxgen-customers";
import { orderData, text } from "@/lib/foxgen-orders";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FoxgenSource } from "@/components/crm/FoxgenStatus";
import { moneyLabel } from "@/lib/foxgen-presentation";
import { foxgenCustomerListOptions } from "@/lib/foxgen-queries";

export const Route = createFileRoute("/_authenticated/foxgen-customers/")({
  validateSearch: FoxgenCustomerSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(foxgenCustomerListOptions(deps)),
  pendingMs: 150,
  pendingComponent: FoxgenCustomersSkeleton,
  errorComponent: FoxgenCustomersError,
  notFoundComponent: () => <p>Foxy AI Hub customers not found.</p>,
  head: () => ({
    meta: [
      { title: "Foxy AI Hub Customers — Foxy AI Hub" },
      {
        name: "description",
        content:
          "Review all Foxy AI Hub members, account contacts, join dates and purchase counts.",
      },
      { property: "og:title", content: "Foxy AI Hub Customers — Foxy AI Hub" },
      {
        property: "og:description",
        content:
          "Review all Foxy AI Hub members, account contacts, join dates and purchase counts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FoxgenCustomers,
});

function FoxgenCustomers() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/foxgen-customers/" });
  const query = useSuspenseQuery(foxgenCustomerListOptions(search));
  const page = search.page ?? 0;
  return (
    <div className="foxgen-section">
      <PageHeader
        title="Store Members"
        description={`${query.data.count} members`}
        actions={
          <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>
            <RefreshCw className={query.isFetching ? "animate-spin" : ""} />
            {query.isFetching ? "Refreshing…" : "Refresh"}
          </Button>
        }
      />
      <div className="mb-4 grid gap-3 rounded-lg border bg-card p-4 shadow-card sm:grid-cols-[minmax(0,1fr)_180px_180px]">
        <div>
          <Label htmlFor="fg-customer-search" className="mb-2 block">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              id="fg-customer-search"
              className="pl-9"
              maxLength={100}
              placeholder="FG- order, Telegram ID, @username, email, member"
              value={search.q ?? ""}
              onChange={(event) =>
                navigate({
                  search: (previous) => ({
                    ...previous,
                    q: event.target.value || undefined,
                    page: undefined,
                  }),
                })
              }
            />
          </div>
        </div>
        <div>
          <Label className="mb-2 block">Purchase history</Label>
          <Select
            value={search.orders ?? "all"}
            onValueChange={(value) =>
              navigate({
                search: (previous) => ({
                  ...previous,
                  page: undefined,
                  orders: FoxgenCustomerSearch.shape.orders.parse(value),
                }),
              })
            }
          >
            <SelectTrigger aria-label="Filter members by purchases">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All members</SelectItem>
              <SelectItem value="with">With orders</SelectItem>
              <SelectItem value="without">Without orders</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-2 block">Country</Label>
          <Select
            value={search.country ?? "all"}
            onValueChange={(value) =>
              navigate({
                search: (previous) => ({
                  ...previous,
                  page: undefined,
                  country: value === "all" ? undefined : value,
                }),
              })
            }
          >
            <SelectTrigger aria-label="Filter members by country">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All countries</SelectItem>
              {query.data.countries.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {query.isRefetchError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Could not refresh Foxy AI Hub customers. Showing the last received information.
        </p>
      )}
      {!query.data.rows.length ? (
        <section className="rounded-lg border bg-card py-12 text-center">
          <Users className="mx-auto mb-4 size-8 text-muted-foreground" />
          <h2 className="text-lg font-semibold">
            {search.q || (search.orders && search.orders !== "all") || search.country
              ? "No matching members"
              : "No Foxy AI Hub members yet"}
          </h2>
        </section>
      ) : (
        <div className="min-w-0 rounded-lg border bg-card shadow-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member ID</TableHead>
                <TableHead>Member</TableHead>
                <TableHead>Country</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Telegram</TableHead>
                <TableHead>Wallet</TableHead>
                <TableHead>Orders</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Last order</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.rows.map((customer) => {
                const data = orderData(customer.data);
                const country = customerCountryLabel(customer.data);
                return (
                  <TableRow key={customer.external_id}>
                    <TableCell className="figure whitespace-nowrap">
                      <Link
                        to="/foxgen-customers/$id"
                        params={{ id: customer.external_id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {memberNumber(customer)}
                      </Link>
                    </TableCell>
                    <TableCell className="min-w-40 max-w-80">
                      <Link
                        to="/foxgen-customers/$id"
                        params={{ id: customer.external_id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {customerFullName(customer)}
                      </Link>
                      <p className="figure mt-1 break-all text-xs text-muted-foreground">
                        {customer.external_id}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{country ?? "—"}</TableCell>
                    <TableCell className="min-w-32 max-w-64 break-all">
                      {text(data["email"] ?? data["customer_email"])}
                    </TableCell>
                    <TableCell className="min-w-28">
                      <p className="break-all">{text(data["telegram_username"])}</p>
                      <p className="text-xs text-muted-foreground">
                        {text(data["telegram_user_id"])}
                      </p>
                    </TableCell>
                    <TableCell className="figure whitespace-nowrap">
                      {moneyLabel(
                        walletBalance(customer.data),
                        typeof data["wallet_currency"] === "string"
                          ? data["wallet_currency"]
                          : null,
                      )}
                    </TableCell>
                    <TableCell>
                      {customer.orderCount === 0 ? (
                        <span className="whitespace-nowrap text-xs text-muted-foreground">
                          No orders yet
                        </span>
                      ) : (
                        <span className="figure">{customer.orderCount}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <FoxgenSource data={data} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {foxgenDate(customer.lastOrder)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {query.data.count > 50 && (
        <div className="mt-4 flex items-center justify-end gap-3">
          <Button
            variant="outline"
            disabled={page === 0}
            onClick={() => navigate({ search: (previous) => ({ ...previous, page: page - 1 }) })}
          >
            Previous
          </Button>
          <span className="figure text-sm">
            {page + 1} / {Math.ceil(query.data.count / 50)}
          </span>
          <Button
            variant="outline"
            disabled={(page + 1) * 50 >= query.data.count}
            onClick={() => navigate({ search: (previous) => ({ ...previous, page: page + 1 }) })}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
