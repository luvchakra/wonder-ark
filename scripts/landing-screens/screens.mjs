/**
 * The landing page's product screens (scripts/build-landing-screens.mjs). Each mirrors one
 * real page -- its title, sections, columns and badges -- filled with a sample business.
 * `file` is the PNG under apps/web/public/screens; `frame` is "desktop" (browser window,
 * 2800x1800) or "mobile" (phone, 752x1624).
 */

/** Executive Dashboard (apps/web/app/(dashboard)/dashboard/page.tsx), on a phone. */
const businessOverview = {
  file: "business-overview",
  frame: "mobile",
  body: ({ icon }) => {
    const card = (label, value, detail) =>
      `<div class="card stat" style="padding:14px 14px"><div class="row between"><span class="value" style="margin:0;font-size:22px">${value}</span>${icon("ChevronRight", 15, { color: "var(--muted-fg)" })}</div><div class="label" style="margin-top:6px">${label}</div>${detail ? `<div class="detail">${detail}</div>` : ""}</div>`;
    const widget = (ic, label, value, detail) =>
      `<div class="card stat" style="padding:14px 14px"><div class="row" style="gap:8px;color:var(--accent-fg)">${icon(ic, 15)}<span style="font-size:12.5px;font-weight:600;color:var(--fg)">${label}</span></div><div class="value" style="font-size:22px;margin-top:8px">${value}</div><div class="detail">${detail}</div></div>`;
    return `
      <div><h1>Executive Dashboard</h1><p class="sub-title">Actionable data and key configuration across every module -- quick links to the areas you manage most.</p></div>
      <div class="card" style="padding:10px"><div class="detail" style="margin:0 0 7px;font-size:11px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:var(--muted-fg)">Quick links</div>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:7px">${[["Settings2", "Admin &amp; settings"], ["BadgeCheck", "Licenses"], ["Gauge", "Usage"], ["CreditCard", "Billing"]].map(([ic, l]) => `<span class="btn sm">${icon(ic, 13)}${l}</span>`).join("")}</div></div>
      <section><h2 style="font-size:17px">Overview</h2>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
          ${card("Businesses", "2")}
          ${card("Offerings", "4")}
          ${card("Prospects", "128", "42 qualified · 18 new")}
          ${card("AI credits (month)", "34%", "212 runs used")}
        </div></section>
      <section><h2 style="font-size:17px">Modules</h2>
        <p class="sub-title" style="font-size:12.5px">What each licensed module needs from you right now.</p>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
          ${widget("Wrench", "Service", "6", "open jobs")}
          ${widget("Package", "Inventory", "3", "low-stock alerts")}
          ${widget("Inbox", "CRM", "4", "open tickets")}
          ${widget("Landmark", "Finance", "2", "documents not posted yet")}
        </div></section>
      <section><h2 style="font-size:17px">Conversions</h2>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
          ${card("Win rate", "31%", "won / (won + lost)")}
          ${card("Avg. fit score", "78", "of scored prospects")}
        </div></section>`;
  },
};

const exportBtn = (icon) => `<span class="btn sm">${icon("Download", 14)}Export${icon("ChevronDown", 13)}</span>`;
const header = (icon, title, subtitle, actions = "") =>
  `<div class="row between" style="align-items:flex-start;gap:16px"><div><h1>${title}</h1>${subtitle ? `<p class="sub-title">${subtitle}</p>` : ""}</div><div class="row" style="gap:8px">${actions || exportBtn(icon)}</div></div>`;

/** Service Schedule (service/schedule), week view. */
const serviceSchedule = {
  file: "fsm-schedule",
  frame: "desktop",
  path: "/aurora-home-services/service/schedule",
  sidebar: {
    module: "service",
    sections: [
      {
        items: [
          ["Dashboard", "LayoutDashboard"],
          ["Jobs", "Briefcase"],
          ["Schedule", "CalendarDays", true],
          ["My Day", "Smartphone"],
          ["Customers", "Users"],
          ["Invoices", "FileText"],
        ],
      },
      { heading: "More", collapsed: true },
    ],
  },
  body: ({ icon }) => {
    const days = ["Mon, 04 Jan", "Tue, 05 Jan", "Wed, 06 Jan", "Thu, 07 Jan", "Fri, 08 Jan"];
    const kindBadge = { work: "info", estimate: "", reminder: "" };
    const chip = ([kind, time, party, subject]) =>
      `<div style="border:1px solid var(--border);border-radius:8px;background:#fff;padding:6px 8px;font-size:11.5px;box-shadow:0 1px 2px oklch(0.22 0.04 265 / 5%)">
        <div class="row" style="gap:6px"><span class="badge ${kindBadge[kind]}" style="height:18px;font-size:10.5px;padding:0 6px${kind === "reminder" ? ";background:#fff" : ""}">${kind}</span><span class="muted">${time}</span></div>
        <div style="font-weight:500;margin-top:4px" class="truncate">${party}</div><div class="muted truncate">${subject}</div></div>`;
    const rows = [
      ["Unassigned", [[], [["estimate", "11:00 am", "Lakeside Dental Clinic", "AC site survey"]], [], [], []]],
      ["Ravi Kumar", [[["work", "09:30 am", "Whitfield Residence", "Annual HVAC tune-up"]], [["work", "10:00 am", "Ridgeview HOA", "Quarterly maintenance"]], [], [["work", "02:00 pm", "Greenleaf Apartments", "Duct cleaning"]], []]],
      ["Meera Nair", [[], [["work", "09:00 am", "Alvarez Household", "Water heater element"]], [["estimate", "03:30 pm", "Okafor Family Homes", "New install quote"]], [], [["work", "11:30 am", "Whitfield Residence", "Thermostat upgrade"]]]],
      ["Dev Patel", [[["reminder", "08:00 am", "Ridgeview HOA", "Filter change due"]], [], [["work", "10:30 am", "Lakeside Dental Clinic", "Chiller inspection"]], [["work", "09:00 am", "Nguyen Residence", "No-cool callout"]], []]],
      ["Sana Iqbal", [[], [], [["work", "01:00 pm", "Greenleaf Apartments", "Pump replacement"]], [], [["estimate", "10:00 am", "Kaveri Villas", "Solar water heater"]]]],
    ];
    const cols = "160px repeat(5, minmax(0, 1fr))";
    return `
      ${header(icon, "Schedule", "Work, estimate, and reminder events for Aurora Home Services, by technician.")}
      <div class="row between">
        <div class="row" style="gap:6px"><span class="btn sm">←</span><span class="btn sm">Today</span><span class="btn sm">→</span>
          <span class="tabs" style="margin-left:8px"><span class="tab">Day</span><span class="tab on">Week</span></span></div>
        <div class="row" style="gap:8px"><span class="btn sm">${icon("Printer", 14)}Print work orders</span><span class="btn sm primary">${icon("Plus", 14)}New event</span></div>
      </div>
      <div class="card" style="overflow:hidden;border-radius:16px">
        <div style="display:grid;grid-template-columns:${cols};background:var(--muted);border-bottom:1px solid var(--border)">
          <div style="padding:10px 14px;font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--muted-fg)">TECHNICIAN</div>
          ${days.map((d) => `<div style="padding:10px 10px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted-fg);border-left:1px solid var(--border)">${d}</div>`).join("")}
        </div>
        ${rows
          .map(
            ([name, cells]) => `<div style="display:grid;grid-template-columns:${cols};border-bottom:1px solid var(--border)">
            <div style="padding:12px 14px;font-size:13px;font-weight:500">${name}</div>
            ${cells.map((events) => `<div style="min-height:76px;padding:6px;border-left:1px solid var(--border);display:flex;flex-direction:column;gap:6px">${events.map(chip).join("")}</div>`).join("")}
          </div>`,
          )
          .join("")}
      </div>`;
  },
};

export const SCREENS = [businessOverview, serviceSchedule];
