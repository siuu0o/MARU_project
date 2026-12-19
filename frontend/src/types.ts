/** MARU domain models for incremental migration from the DOM controller. */
export type Permission = 'owner' | 'edit' | 'view' | 'none';
export type ExhibitionVisibility = 'public' | 'private';
export type ArtworkKind = '회화' | '사진' | '영상' | '조각' | '설치';

export interface ArtworkPlacement {
  id: number;
  name: string;
  kind: ArtworkKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  circle?: boolean;
}

export interface ExhibitionMember {
  id: string;
  name: string;
  email?: string;
  permission: 'edit' | 'view';
}

export interface ApprovalRequest {
  id: string;
  layout: string;
  requesterId: string;
  comment?: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface Exhibition {
  id: string;
  title: string;
  description?: string;
  layout: string;
  layouts: Record<string, ArtworkPlacement[]>;
  compareLayouts: string[];
  visibility: ExhibitionVisibility;
  ownerId: string;
  members: ExhibitionMember[];
  finalLayout?: string | null;
  approvalRequests?: ApprovalRequest[];
}

export interface SimulationSettings {
  visitorCount: number;
  repetitions: number;
  minStay: number; // seconds
  maxStay: number; // seconds
  arrivalRate: number; // visitors / hour
}

export interface UserProfile {
  name: string;
  email: string;
}

export interface MaruState extends SimulationSettings {
  title: string;
  layout: string;
  layouts: Record<string, ArtworkPlacement[]>;
  currentShowId: string;
  shows: Exhibition[];
  compareLayouts: string[];
  currentUserId: string | null;
  accountProfiles: Record<string, UserProfile>;
}
