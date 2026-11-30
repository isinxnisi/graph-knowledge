export const productMarkets={
  JP:{label:"日本",host:"www.amazon.co.jp"},
  US:{label:"米国",host:"www.amazon.com"},
  UK:{label:"英国",host:"www.amazon.co.uk"},
  AU:{label:"オーストラリア",host:"www.amazon.com.au"},
} as const;

export type ProductMarket=keyof typeof productMarkets;
export const productMarketCodes=Object.keys(productMarkets) as ProductMarket[];
export const amazonProductHosts=new Set<string>(Object.values(productMarkets).map(({host})=>host));

export const productMarketLabelsEn={
  JP:"Japan",US:"United States",UK:"United Kingdom",AU:"Australia",
} satisfies Record<ProductMarket,string>;

export function isProductMarket(value:string|null):value is ProductMarket{
  return value!==null&&Object.hasOwn(productMarkets,value);
}
