export const ISSUE_TYPES = ["pothole", "road_crack", "garbage", "open_drain", "waterlogging", "other"] as const;
export const VISUAL_CLASSES = ["minor", "moderate", "severe"] as const;

export type IssueType = (typeof ISSUE_TYPES)[number];
export type VisualClass = (typeof VISUAL_CLASSES)[number];
