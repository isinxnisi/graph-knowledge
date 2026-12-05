import {themeReadingImage} from "../../../../lib/server/theme-reading-image";
export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{themeId:string}>}){return themeReadingImage((await params).themeId,"ja",new URL(request.url).searchParams);}
