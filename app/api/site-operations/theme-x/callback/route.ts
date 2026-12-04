import {operatorXAction} from "../../../../../lib/server/theme-x-http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const GET=(request:Request)=>operatorXAction(request,true);
