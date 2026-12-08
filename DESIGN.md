# Design: "workshop job board"
A confident automotive instrument, not a SaaS template. Warm light work surfaces, dark ink chrome.

## Tokens (define in globals.css `@theme`)
- ink #111513 (nav, headings, text), ink-2 #4a524d
- paper #f6f4ee (page), panel #fffdf8, rule #dcd8cc
- lime #c6f24e: primary action, selected slot, "now" line. Ink text on lime; never lime text on light.
- Status (always with a text label): confirmed #2f5fd0, checked-in #7a4bc2, in-progress #9a5800, ready #1d7f4e, completed #5d655f, cancelled #b3372f.

## Type and shape
next/font: Barlow Condensed (display, big numerals, references) and Inter (UI). Tabular numbers for times and money.
Radius 2-6px. Hairline rules and alignment instead of card grids. Registration numbers styled as plates. No gradients.

## Customer (booking first, mobile first)
Dashboard: next appointment with lifecycle rail and ETA on top, one clear "Book a service" action, then active, vehicles, history.
Booking: Vehicle → Service → Time → Review → Confirmation, with a persistent "job ticket" (service, duration, price, finish time). Slot grid grouped morning/afternoon, unavailable slots visibly disabled; on 409 reload slots.
Detail: vertical timeline with time, actor, remarks; cancel button or the reason it is blocked.

## Manager (schedule first, desktop dense)
Landing is today's board. Nav: Schedule, Appointments, Resources, Analytics.
- Viz 1 Schedule: rows are bays (toggle technicians), x is 09:00-18:00, blocks coloured by status, gaps visibly empty, now line; click or Enter opens a detail drawer with status actions. Mobile: horizontal scroll with sticky row labels.
- Viz 2 Volume: SVG bars per day, range presets, value labels, table fallback.
- Viz 3 Utilization: horizontal bars per bay and technician with %, reserved minutes, flags (>=75% overloaded, <=35% underused).

## Quality bar
Loading, empty, error with retry, and success feedback on every data view. Labelled inputs, visible focus, keyboard operable, 44px touch targets, reduced motion respected. Motion only for step changes and the drawer.
