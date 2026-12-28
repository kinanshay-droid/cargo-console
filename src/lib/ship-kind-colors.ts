// Per-kind colors for the "active shipments" cards (export blue, import teal,
// domestic amber, drop purple): tinted card, matching border, header text and
// count badge. Shared by the Operations and Pickup/Distribution dashboards.
export type ShipKindKey = "export" | "import" | "distribution" | "domestic";

export const SHIP_KIND_CARD: Record<ShipKindKey, { card: string; head: string; badge: string }> = {
  export: {
    card: "border-[#378ADD]/50 bg-[#378ADD]/[0.08]",
    head: "text-[#185FA5] dark:text-[#85B7EB] border-[#378ADD]/30",
    badge: "bg-[#378ADD]/20 text-[#185FA5] dark:text-[#85B7EB]",
  },
  import: {
    card: "border-[#1D9E75]/50 bg-[#1D9E75]/[0.08]",
    head: "text-[#0F6E56] dark:text-[#5DCAA5] border-[#1D9E75]/30",
    badge: "bg-[#1D9E75]/20 text-[#0F6E56] dark:text-[#5DCAA5]",
  },
  domestic: {
    card: "border-[#BA7517]/50 bg-[#BA7517]/[0.08]",
    head: "text-[#854F0B] dark:text-[#EF9F27] border-[#BA7517]/30",
    badge: "bg-[#BA7517]/20 text-[#854F0B] dark:text-[#EF9F27]",
  },
  distribution: {
    card: "border-[#7F77DD]/50 bg-[#7F77DD]/[0.08]",
    head: "text-[#534AB7] dark:text-[#AFA9EC] border-[#7F77DD]/30",
    badge: "bg-[#7F77DD]/20 text-[#534AB7] dark:text-[#AFA9EC]",
  },
};
