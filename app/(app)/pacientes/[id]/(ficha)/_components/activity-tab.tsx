import { ActivityList } from "@/components/activity/activity-list";
import { Card, CardHeader } from "@/components/ui/card";
import type { ActivityItem } from "@/features/activity/queries";

/** Pestaña "Actividad": cada cambio del paciente, con quién lo hizo y cuándo. */
export function ActivityTab({ items, timeZone }: { items: ActivityItem[]; timeZone: string }) {
  return (
    <Card>
      <CardHeader title="Actividad" description="Cada cambio, con quién lo hizo y cuándo." />
      <ActivityList items={items} timeZone={timeZone} />
    </Card>
  );
}
