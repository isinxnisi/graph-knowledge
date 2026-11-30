import {describe,expect,it,vi} from 'vitest';
import {readAmazonListing} from '../scripts/product-management/amazon-listing';

const asin='B0FBWT1WGW';
const url='https://www.amazon.co.uk/dp/'+asin;
const html=(content:string,status=200)=>new Response(content,{status,headers:{'Content-Type':'text/html; charset=utf-8'}});

describe('Amazon listing evidence for Codex',()=>{
 it('uses the edition in the product page title for the matching ASIN',async()=>{
  const request=vi.fn(async()=>html('<title>The Hidden Fortress (Blu-ray) [Region B]: Amazon.co.uk: Cast</title>'+
   '<link rel="canonical" href="'+url+'"><input type="hidden" value="'+asin+'" id="ASIN">'+
   '<span id="productTitle">The Hidden Fortress</span>'));
  await expect(readAmazonListing('UK',asin,request)).resolves.toEqual({
   status:200,listing:{title:'The Hidden Fortress (Blu-ray) [Region B]'},
  });
  expect(request).toHaveBeenCalledWith(new URL(url),expect.objectContaining({redirect:'manual'}));
 });

 it('reads the visible product name when the document title does not identify it',async()=>{
  const request=async()=>html('<title>Amazon.com.au</title><input id="ASIN" value="'+asin+'">'+
   '<span id="productTitle">Arts &amp; Crafts <b>Kit</b></span>');
  await expect(readAmazonListing('AU',asin,request)).resolves.toEqual({status:200,listing:{title:'Arts & Crafts Kit'}});
 });

 it('distinguishes an HTTP 200 without a readable product from a confirmed title',async()=>{
  const request=async()=>html('<title>Amazon.co.uk</title><form action="/errors/validateCaptcha"></form><div data-asin="'+asin+'">Related item</div>');
  await expect(readAmazonListing('UK',asin,request)).resolves.toEqual({status:200,problem:'not-a-product'});
 });

 it('rejects product details with a different ASIN or a conflicting canonical marketplace',async()=>{
  for(const canonical of ['https://www.amazon.co.uk/dp/B0FBWWTPV9','https://www.amazon.com/dp/'+asin]){
   const request=async()=>html('<link rel="canonical" href="'+canonical+'"><input id="ASIN" value="'+asin+'">'+
    '<span id="productTitle">The Hidden Fortress</span>');
   await expect(readAmazonListing('UK',asin,request)).resolves.toEqual({status:200,problem:'asin-mismatch'});
  }
 });

 it('keeps the retailer response when the listing request is denied',async()=>{
  await expect(readAmazonListing('UK',asin,async()=>html('Unavailable',503))).resolves.toEqual({status:503});
 });

 it('caps how much product page content it will read',async()=>{
  const request=async()=>html(' '.repeat(4*1024*1024+1));
  await expect(readAmazonListing('UK',asin,request)).resolves.toEqual({status:200,problem:'too-large'});
 });
});
