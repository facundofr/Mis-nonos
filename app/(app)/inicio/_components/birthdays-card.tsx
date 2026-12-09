import { Cake } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import {
  BIRTHDAY_WINDOW_DAYS,
  birthdayMonthDays,
  birthdayWhen,
  upcomingBirthdays,
  type UpcomingBirthday,
} from "@/features/residents/birthdays";
import { fullName } from "@/features/residents/format";
import { listBirthdayCandidates } from "@/features/residents/queries";
import { inTenant } from "@/lib/actions";

import type { HomeContext } from "./home-context";

/**
 * Cumpleaños de hoy y de los próximos 7 días (D15), con la fecha de la sede.
 * Si no hay ninguno, no ocupa lugar.
 */
export async function Birthdays({ home }: { home: HomeContext }) {
  const { context, site, today } = home;
  const candidates = await inTenant(context, (tx) =>
    listBirthdayCandidates(tx, { siteId: site.id, monthDays: birthdayMonthDays(today) }),
  );
  const birthdays = upcomingBirthdays(candidates, today);
  if (birthdays.length === 0) return null;
  return <BirthdaysCard birthdays={birthdays} />;
}

export function BirthdaysCard({ birthdays }: { birthdays: UpcomingBirthday[] }) {
  return (
    <Card aria-labelledby="cumpleanos">
      <CardHeader
        id="cumpleanos"
        title={
          <span className="flex items-center gap-2">
            <Cake aria-hidden="true" className="size-5 text-primary-ink" />
            Cumpleaños
          </span>
        }
        description={`Hoy y los próximos ${BIRTHDAY_WINDOW_DAYS} días.`}
      />
      <ul className="divide-y">
        {birthdays.map((birthday) => (
          <li key={birthday.residentId}>
            <Link
              href={`/pacientes/${birthday.residentId}` as Route}
              className="flex items-center gap-3 px-5 py-3 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-medium">{fullName(birthday)}</span>
                <span className="text-[13px] text-muted-foreground">
                  {birthday.daysUntil === 0 ? "Cumple" : "Va a cumplir"} {birthday.turning} años
                  {birthday.roomLabel ? ` · Hab. ${birthday.roomLabel}` : ""}
                </span>
              </span>
              {birthday.daysUntil === 0 ? (
                <Badge tone="success">Hoy</Badge>
              ) : (
                <span className="shrink-0 text-[13px] font-medium text-muted-foreground first-letter:uppercase">
                  {birthdayWhen(birthday)}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
