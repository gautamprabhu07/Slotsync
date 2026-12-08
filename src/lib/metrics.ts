import { OPERATING_MIN } from "./time";

/** Reserved minutes over 540 operating minutes per resource per day, to one decimal. */
export const utilizationPct = (reservedMin: number, days: number) =>
  Math.round((reservedMin / (OPERATING_MIN * days)) * 1000) / 10;
