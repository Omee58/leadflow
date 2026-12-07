export const qualificationStatuses = ['Queued','Running','Completed','Failed','Cancelled'] as const;
export type QualificationJob = {
  status:typeof qualificationStatuses[number];
  attempts:number;
  queuedAt?:string;
  startedAt?:string;
  finishedAt?:string;
  message?:string;
};
export type FollowUp = {_id:string;name:string;company?:string;followUp:string};
export type QualificationRun = {_id:string;name:string;qualificationJob:QualificationJob};
export type Page<T> = {items:T[];total:number;page:number;limit:number};
