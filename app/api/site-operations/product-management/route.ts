import {productManagementBridgeCommand} from '../../../../lib/domain/product-management';
import {KnowledgeError} from '../../../../lib/server/knowledge-foundation';
import {memberHandle,memberInput,memberJson} from '../../../../lib/server/member/http';
import {authorizeProductOperator} from '../../../../lib/server/member/product-editorial';
import {memberRuntime} from '../../../../lib/server/member/runtime';
import {productBridgeOwner,productManagement} from '../../../../lib/server/product-management';
import {operatorThemePool} from '../../../../lib/server/theme-operator-preview';

export const dynamic='force-dynamic';
export const runtime='nodejs';

export async function POST(request:Request){
 return memberHandle(async()=>{
  try{
   const {pool,config}=memberRuntime();
   const owner=productBridgeOwner(request.headers,config.origin);
   await authorizeProductOperator(pool,owner);
   const command=await memberInput(request,productManagementBridgeCommand,11_300_000);
   const value=await productManagement(pool,await operatorThemePool(),config.origin,owner,command);
   return memberJson(value);
  }catch(error){
   if(error instanceof KnowledgeError)return memberJson({ok:false,code:error.code,message:error.message},error.status);
   throw error;
  }
 });
}
