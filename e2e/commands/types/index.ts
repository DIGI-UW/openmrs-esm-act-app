import { type ActRole } from '../metadata';

export interface Clinic {
  uuid: string;
  name: string;
  description: string;
  tags: Array<string>;
  parent?: string;
}

export interface ActUser {
  username: string;
  role: ActRole;
  familyName: string;
  clinics: Array<string>;
}

export interface Patient {
  uuid: string;
  identifier: string;
  givenName: string;
  familyName: string;
  fullName: string;
}

export interface Obs {
  concept: string;
  value?: string | number;
  groupMembers?: Array<Obs>;
}

export interface Study {
  uuid: string;
  name: string;
}
