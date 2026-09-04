const MINUTE_MS = 60_000;

const time = (value) => new Date(value).getTime();

export const intervalsOverlap = (startA, endA, startB, endB) =>
  time(startA) < time(endB) && time(endA) > time(startB);

export const intervalFits = (start, end, allowedStart, allowedEnd) =>
  time(start) >= time(allowedStart) &&
  time(end) <= time(allowedEnd) &&
  time(start) < time(end);

export const endAfterMinutes = (start, durationMin) =>
  new Date(time(start) + durationMin * MINUTE_MS);

export const intervalDurationMinutes = (start, end) =>
  (time(end) - time(start)) / MINUTE_MS;

export const hasSectionConflict = (
  selectedBlocks,
  sectionId,
  startTime,
  endTime,
) =>
  selectedBlocks.some(
    (block) =>
      block.sectionId === sectionId &&
      intervalsOverlap(block.startTime, block.endTime, startTime, endTime),
  );

export const hasResourceConflict = (
  selectedBlocks,
  resourceId,
  startTime,
  endTime,
) =>
  selectedBlocks.some(
    (block) =>
      block.resources.some((assignment) => assignment.resourceId === resourceId) &&
      intervalsOverlap(block.startTime, block.endTime, startTime, endTime),
  );
