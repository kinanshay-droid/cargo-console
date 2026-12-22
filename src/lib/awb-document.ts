// Builds a printable Air Waybill (IATA-style layout) from a case's data.
// Returns a full HTML document string, shown in an iframe and printed from it
// (same approach as the courier task report).

export type AwbData = {
  mawb: string;
  hawb: string;
  shipperName: string;
  shipperAddress: string;
  consigneeName: string;
  consigneeAddress: string;
  issuedBy: string;
  agentName: string;
  agentCity: string;
  accountingInfo: string;
  originAirport: string;
  destAirport: string;
  carrier: string;
  flight: string;
  flightDate: string;
  currency: string;
  declaredCarriage: string;
  declaredCustoms: string;
  insurance: string;
  handlingInfo: string;
  pieces: string;
  grossWeight: string;
  chargeableWeight: string;
  natureOfGoods: string[];
  reference: string;
  executedDate: string;
  executedPlace: string;
  // Optional boxes, filled by hand in the editor.
  shipperAccount?: string;
  consigneeAccount?: string;
  agentIata?: string;
  rateClass?: string;
  rate?: string;
  total?: string;
  weightCharge?: string;
  otherCharges?: string;
  chargesType?: string;
  signatureShipper?: string;
  signatureCarrier?: string;
  freeText?: string;
};

/** Editable fields in the AWB editor, in form order. */
export const AWB_FIELDS: { key: keyof AwbData; label: string; area?: boolean; group: string }[] = [
  { key: "mawb", label: "מספר AWB", group: "כללי" },
  { key: "hawb", label: "מספר HAWB", group: "כללי" },
  { key: "reference", label: "Reference / Optional Shipping Information", group: "כללי" },
  { key: "shipperName", label: "Shipper - שם", group: "שולח ונמען" },
  { key: "shipperAddress", label: "Shipper - כתובת", area: true, group: "שולח ונמען" },
  { key: "shipperAccount", label: "Shipper's Account Number", group: "שולח ונמען" },
  { key: "consigneeName", label: "Consignee - שם", group: "שולח ונמען" },
  { key: "consigneeAddress", label: "Consignee - כתובת", area: true, group: "שולח ונמען" },
  { key: "consigneeAccount", label: "Consignee's Account Number", group: "שולח ונמען" },
  { key: "issuedBy", label: "Issued by", group: "סוכן" },
  { key: "agentName", label: "Issuing Carrier's Agent - שם", group: "סוכן" },
  { key: "agentCity", label: "Agent - עיר", group: "סוכן" },
  { key: "agentIata", label: "Agent's IATA Code", group: "סוכן" },
  { key: "accountingInfo", label: "Accounting Information", area: true, group: "סוכן" },
  { key: "originAirport", label: "Airport of Departure", group: "מסלול" },
  { key: "destAirport", label: "Airport of Destination", group: "מסלול" },
  { key: "carrier", label: "By First Carrier", group: "מסלול" },
  { key: "flight", label: "Flight", group: "מסלול" },
  { key: "flightDate", label: "Flight Date", group: "מסלול" },
  { key: "currency", label: "Currency", group: "ערכים" },
  { key: "declaredCarriage", label: "Declared Value for Carriage", group: "ערכים" },
  { key: "declaredCustoms", label: "Declared Value for Customs", group: "ערכים" },
  { key: "insurance", label: "Amount of Insurance", group: "ערכים" },
  { key: "handlingInfo", label: "Handling Information", area: true, group: "מטען" },
  { key: "pieces", label: "No. of Pieces", group: "מטען" },
  { key: "grossWeight", label: "Gross Weight", group: "מטען" },
  { key: "chargeableWeight", label: "Chargeable Weight", group: "מטען" },
  { key: "rateClass", label: "Rate Class", group: "מטען" },
  { key: "rate", label: "Rate / Charge", group: "מטען" },
  { key: "total", label: "Total", group: "מטען" },
  {
    key: "natureOfGoods",
    label: "Nature and Quantity of Goods (שורה לכל פריט)",
    area: true,
    group: "מטען",
  },
  { key: "chargesType", label: "Prepaid / Collect", group: "חיובים" },
  { key: "weightCharge", label: "Weight Charge", group: "חיובים" },
  { key: "otherCharges", label: "Other Charges", area: true, group: "חיובים" },
  { key: "signatureShipper", label: "Signature of Shipper or his Agent (שם)", group: "חתימות" },
  {
    key: "signatureCarrier",
    label: "Signature of Issuing Carrier or its Agent (שם)",
    group: "חתימות",
  },
  { key: "executedDate", label: "Executed on (date)", group: "חתימות" },
  { key: "executedPlace", label: "at (place)", group: "חתימות" },
  { key: "freeText", label: "הערות חופשיות (מודפס בתחתית השטר)", area: true, group: "חתימות" },
];

function esc(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function multi(v: string): string {
  return esc(v).replace(/\n/g, "<br>");
}

export function buildAwbHtml(d: AwbData): string {
  const cell = (label: string, value: string, style = "") =>
    `<div class="c" style="${style}"><div class="l">${esc(label)}</div><div class="v">${multi(value)}</div></div>`;

  const goods = d.natureOfGoods.map((g) => multi(g)).join("<br>");

  return `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Air Waybill ${esc(d.mawb)}</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, "Heebo", sans-serif; font-size: 10px; color: #000; margin: 0; padding: 0; }
  .awb { width: 194mm; margin: 0 auto; border: 1.5px solid #000; }
  .row { display: grid; border-bottom: 1px solid #000; }
  .row:last-child { border-bottom: 0; }
  .c { border-inline-end: 1px solid #000; padding: 3px 5px; min-height: 16mm; position: relative; overflow: hidden; }
  .c:last-child { border-inline-end: 0; }
  .l { font-size: 7.5px; color: #333; text-transform: none; margin-bottom: 2px; }
  .v { font-size: 10.5px; font-weight: 600; line-height: 1.3; word-break: break-word; }
  .head { display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; border-bottom: 1px solid #000; background: #f1f1f1; }
  .head .no { font-size: 15px; font-weight: 800; letter-spacing: 1px; }
  .title { font-size: 16px; font-weight: 800; }
  .legal { font-size: 6.6px; line-height: 1.25; }
  .goods-head { font-size: 7.5px; text-align: center; background: #f1f1f1; }
  .goods-head .c, .goods-body .c { min-height: 0; }
  .goods-body .c { min-height: 62mm; }
  .big { font-size: 12px; }
  .sig { min-height: 18mm; }
  .note { font-size: 6.6px; padding: 3px 5px; }
</style></head><body>
<div class="awb">
  <div class="head">
    <div class="no">${esc(d.mawb || "---  ----  ----")}</div>
    <div class="title">Air Waybill</div>
    <div>${d.hawb ? `HAWB: <b>${esc(d.hawb)}</b>` : ""}</div>
  </div>

  <div class="row" style="grid-template-columns: 1.25fr 1fr;">
    <div style="border-inline-end:1px solid #000;">
      ${cell("Shipper's Name and Address", `${d.shipperName}\n${d.shipperAddress}${d.shipperAccount ? `\nAcct: ${d.shipperAccount}` : ""}`.trim(), "min-height:30mm;border-inline-end:0;border-bottom:1px solid #000;")}
      ${cell("Consignee's Name and Address", `${d.consigneeName}\n${d.consigneeAddress}${d.consigneeAccount ? `\nAcct: ${d.consigneeAccount}` : ""}`.trim(), "min-height:30mm;border-inline-end:0;")}
    </div>
    <div>
      <div class="c" style="min-height:30mm;border-inline-end:0;border-bottom:1px solid #000;">
        <div class="l">Not Negotiable</div>
        <div class="title" style="margin:3px 0;">Air Waybill</div>
        <div class="l">Issued by</div>
        <div class="v">${multi(d.issuedBy)}</div>
        <div class="legal" style="margin-top:4px;">Copies 1, 2 and 3 of this Air Waybill are originals and have the same validity.</div>
      </div>
      <div class="c legal" style="min-height:30mm;border-inline-end:0;">
        It is agreed that the goods described herein are accepted in apparent good order and condition (except as noted)
        for carriage SUBJECT TO THE CONDITIONS OF CONTRACT ON THE REVERSE HEREOF. ALL GOODS MAY BE CARRIED BY ANY OTHER
        MEANS INCLUDING ROAD OR ANY OTHER CARRIER UNLESS SPECIFIC CONTRARY INSTRUCTIONS ARE GIVEN HEREON BY THE SHIPPER.
      </div>
    </div>
  </div>

  <div class="row" style="grid-template-columns: 1.25fr 1fr;">
    ${cell("Issuing Carrier's Agent Name and City", `${d.agentName}${d.agentCity ? `\n${d.agentCity}` : ""}${d.agentIata ? `\nIATA: ${d.agentIata}` : ""}`, "min-height:20mm;")}
    ${cell("Accounting Information", d.accountingInfo, "min-height:20mm;")}
  </div>

  <div class="row" style="grid-template-columns: 1.25fr 1fr;">
    ${cell("Airport of Departure (Addr. of First Carrier) and Requested Routing", d.originAirport, "min-height:13mm;")}
    ${cell("Reference Number / Optional Shipping Information", d.reference, "min-height:13mm;")}
  </div>

  <div class="row" style="grid-template-columns: 1fr 1fr 1fr 0.7fr 1fr 1fr;">
    ${cell("To (Airport of Destination)", d.destAirport, "min-height:13mm;")}
    ${cell("By First Carrier", d.carrier, "min-height:13mm;")}
    ${cell("Requested Flight / Date", `${d.flight}${d.flightDate ? ` / ${d.flightDate}` : ""}`, "min-height:13mm;")}
    ${cell("Currency", d.currency, "min-height:13mm;")}
    ${cell("Declared Value for Carriage", d.declaredCarriage, "min-height:13mm;")}
    ${cell("Declared Value for Customs", d.declaredCustoms, "min-height:13mm;")}
  </div>

  <div class="row" style="grid-template-columns: 1fr 1fr;">
    ${cell("Amount of Insurance", d.insurance, "min-height:11mm;")}
    ${cell("Handling Information", d.handlingInfo, "min-height:11mm;")}
  </div>

  <div class="row goods-head" style="grid-template-columns: 0.7fr 1fr 1fr 3.4fr;">
    <div class="c">No. of Pieces RCP</div>
    <div class="c">Gross Weight (kg)</div>
    <div class="c">Chargeable Weight</div>
    <div class="c">Nature and Quantity of Goods (incl. Dimensions or Volume)</div>
  </div>
  <div class="row goods-body" style="grid-template-columns: 0.7fr 1fr 1fr 3.4fr;">
    ${cell("", d.pieces, "")}
    ${cell("", d.grossWeight, "")}
    ${cell("", d.chargeableWeight, "")}
    <div class="c"><div class="v" style="font-weight:500;">${goods}</div>${
      d.rateClass || d.rate || d.total
        ? `<div class="v" style="margin-top:6px;font-weight:500;">${[
            d.rateClass ? `Rate class: ${esc(d.rateClass)}` : "",
            d.rate ? `Rate/Charge: ${esc(d.rate)}` : "",
            d.total ? `Total: ${esc(d.total)}` : "",
          ]
            .filter(Boolean)
            .join(" &nbsp;|&nbsp; ")}</div>`
        : ""
    }</div>
  </div>

  <div class="row" style="grid-template-columns: 1fr 1fr;">
    <div class="c note" style="min-height:24mm;">
      Shipper certifies that the particulars on the face hereof are correct and that insofar as any part of the consignment
      contains dangerous goods, such part is properly described by name and is in proper condition for carriage by air
      according to the applicable Dangerous Goods Regulations.
      <div class="sig"><div class="v">${esc(d.signatureShipper ?? "")}</div></div>
      <div class="l">Signature of Shipper or his Agent</div>
    </div>
    <div class="c" style="min-height:24mm;">
      <div class="l">Other Charges${d.chargesType ? ` (${esc(d.chargesType)})` : ""}</div>
      <div class="v">${d.weightCharge ? `Weight charge: ${esc(d.weightCharge)}<br>` : ""}${multi(d.otherCharges ?? "")}</div>
    </div>
  </div>

  <div class="row" style="grid-template-columns: 1fr 1fr 1fr;">
    ${cell("Executed on (date)", d.executedDate, "min-height:14mm;")}
    ${cell("at (place)", d.executedPlace, "min-height:14mm;")}
    ${cell("Signature of Issuing Carrier or its Agent", d.signatureCarrier ?? "", "min-height:14mm;")}
  </div>
</div>
${d.freeText?.trim() ? `<div style="width:194mm;margin:4mm auto 0;font-size:10px;white-space:pre-wrap;"><b>Remarks:</b> ${esc(d.freeText)}</div>` : ""}
</body></html>`;
}
