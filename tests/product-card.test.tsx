// @vitest-environment jsdom
import {it,expect,vi,afterEach} from "vitest";
import {render,screen,cleanup,fireEvent,waitFor,act} from "@testing-library/react";
vi.mock('next/image',()=>({default:({unoptimized,...props}:React.ImgHTMLAttributes<HTMLImageElement>&{unoptimized?:boolean})=>{ void unoptimized;
 // Native image events are used to exercise the component's failure state.
 // eslint-disable-next-line @next/next/no-img-element
 return <img {...props} alt={props.alt??''}/>; }}));
const uiLocale=vi.hoisted(()=>({current:'ja' as 'ja'|'en'}));
vi.mock('../lib/client/ui-locale',()=>({useUiLocale:()=>({locale:uiLocale.current})}));
import {RelatedProducts,EntityProducts,ThemeProductLinks,type ProductCardItem} from '../components/ThemeProducts';
import {PurchaseRegionProvider} from '../components/PurchaseRegion';
const purchaseRegionKey='plunode.purchase-region.v1';
afterEach(()=>{
 cleanup();
 localStorage.removeItem(purchaseRegionKey);
 uiLocale.current='ja';
});
const item:ProductCardItem={product:{id:'calendar:one',workId:'calendar:one',title:'Original long English title',displayName:{ja:'ジェームズ・ウェッブ宇宙望遠鏡 カレンダー',en:'Webb calendar'},author:'',edition:'',language:'ja',category:'calendar',year:2027,metadataSource:'https://www.amazon.co.jp/dp/B0GMV4CK32',image:{url:'/api/knowledge/product-images/'+'a'.repeat(64),width:1254,height:1254,role:'illustration',alt:{ja:'紹介イラスト',en:'Illustration'}}},reason:{ja:'宇宙の景色を日々の暮らしへ。',en:'Space in everyday life.'},target:{kind:'theme',id:'t',revision:1},status:'ready',offer:{productId:'calendar:one',marketplace:'JP',asin:'B0GMV4CK32',status:'ready',affiliateUrl:'https://link.amazon/B0cLIilgt',checkedAt:'2026-11-10T00:00:00Z',image:undefined},alternatives:[]};
it('完成画面に画像・紹介・購入ボタン・短い広告表記・参加者表示を一緒に出す',()=>{
 render(<RelatedProducts items={[item]} market="JP" onMarket={()=>{}} en={false}/>);
 expect(screen.getByText('関連アイテム')).toBeTruthy();expect(screen.getByText('Amazonアフィリエイト')).toBeTruthy();expect(screen.getByText('紹介用イメージ')).toBeTruthy();expect(screen.getByRole('img',{name:'紹介イラスト'}).getAttribute('src')).toContain('size=small');
 const link=screen.getByRole('link',{name:'Amazonで購入する'});expect(link.getAttribute('href')).toBe('https://link.amazon/B0cLIilgt');expect(link.getAttribute('rel')).toContain('sponsored');expect(screen.getByText(/適格販売により収入/)).toBeTruthy();expect(screen.queryByText('地域未対応の試作を比較')).toBeNull();
});
it('運営用の商品比較では確認済みの別地域を選べる',()=>{
 render(<RelatedProducts items={[{...item,offer:null,alternatives:[item.offer!],status:'unverified'}]} market="US" onMarket={()=>{}} en={false} showUnavailable/>);
 expect(screen.queryByRole('link',{name:'Amazonで購入する'})).toBeNull();expect(screen.getByText('他の地域の購入先を見る')).toBeTruthy();expect(screen.getByRole('link',{name:'Amazon 日本'}).getAttribute('href')).toBe('https://link.amazon/B0cLIilgt');
});

it('画像取得が失敗しても紹介と確認済み購入先を残す',()=>{
 render(<RelatedProducts items={[item]} market="JP" onMarket={()=>{}} en={false}/>);
 fireEvent.error(screen.getByRole('img',{name:'紹介イラスト'}));
 expect(screen.getByText('画像を表示できません')).toBeTruthy();
 expect(screen.getByText('宇宙の景色を日々の暮らしへ。')).toBeTruthy();
 expect(screen.getByRole('link',{name:'Amazonで購入する'}).getAttribute('href')).toBe('https://link.amazon/B0cLIilgt');
});


it('未確認の言語や画像を補わず、紹介と購入先を表示する',()=>{
 const unknown={...item,product:{...item.product,language:'und',image:undefined}};
 render(<RelatedProducts items={[unknown]} market="JP" onMarket={()=>{}} en={false}/>);
 expect(screen.queryByText('UND')).toBeNull();expect(screen.queryByText('英語版')).toBeNull();expect(screen.queryByText('日本語版')).toBeNull();
 expect(screen.queryByRole('img')).toBeNull();expect(screen.getByText('画像は準備中')).toBeTruthy();
 expect(screen.getByRole('link',{name:'Amazonで購入する'}).getAttribute('href')).toBe(item.offer!.affiliateUrl);
});

it('購入地域の切替中は選択を保ち、選んだ地域の商品だけ表示する',async()=>{
 const american:ProductCardItem={...item,product:{...item.product,id:'book:us',title:'米国向けの版',displayName:undefined},
  offer:{...item.offer!,productId:'book:us',marketplace:'US',affiliateUrl:'https://www.amazon.com/dp/B0GMV4CK32'}};
 const usOnly:ProductCardItem={...american,offer:null,alternatives:[american.offer!],status:'unverified'};
 const jpOnly:ProductCardItem={...item,offer:null,alternatives:[item.offer!],status:'unverified'};
 const responses:Record<string,ProductCardItem[]>={JP:[item,usOnly],US:[jpOnly,american],UK:[jpOnly,usOnly]};
 const requests:{market:string;respond:()=>void}[]=[];
 const fetchMock=vi.spyOn(globalThis,'fetch').mockImplementation(url=>new Promise<Response>(resolve=>{
  const market=new URL(String(url),'https://example.com').searchParams.get('marketplace')!;
  requests.push({market,respond:()=>resolve({ok:true,json:async()=>({products:responses[market]})} as Response)});
 }));
 try{
  render(<EntityProducts entityId="shared-work"/>);
  await act(async()=>requests[0].respond());
  const select=screen.getByRole('combobox',{name:'購入地域'});
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('link',{name:'Amazonで購入する'}).getAttribute('href')).toBe(item.offer!.affiliateUrl);
  expect(screen.queryByText('米国向けの版')).toBeNull();
  fireEvent.change(select,{target:{value:'US'}});
  expect(screen.getByRole('combobox',{name:'購入地域'})).toBe(select);
  expect(screen.getByRole('status').textContent).toBe('読み込み中…');
  expect(screen.queryByRole('article')).toBeNull();
  await act(async()=>requests[1].respond());
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('link',{name:'Amazonで購入する'}).getAttribute('href')).toBe(american.offer!.affiliateUrl);
  fireEvent.change(select,{target:{value:'UK'}});
  await act(async()=>requests[2].respond());
  expect(screen.getByRole('combobox',{name:'購入地域'})).toBe(select);
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getAllByText('この地域の購入リンクはありません。')).toHaveLength(1);
  expect(screen.queryByText(/適格販売により収入/)).toBeNull();
  fireEvent.change(select,{target:{value:'JP'}});
  await act(async()=>requests[3].respond());
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(requests.map(r=>r.market)).toEqual(['JP','US','UK','JP']);
 }finally{fetchMock.mockRestore();}
});

it('通常グラフのEntityカードは切替時に前の商品の表示と通信を残さない',async()=>{
 const calls:{signal?:AbortSignal|null;resolve:(r:Response)=>void}[]=[];
 const fetchMock=vi.spyOn(globalThis,'fetch').mockImplementation((_url,init)=>new Promise<Response>(resolve=>calls.push({signal:init?.signal,resolve})));
 try{
  const v=render(<EntityProducts entityId="pluto"/>);
  await act(async()=>calls[0].resolve({ok:true,json:async()=>({products:[item]})} as Response));
  expect(screen.getByRole('link',{name:'Amazonで購入する'})).toBeTruthy();
  expect(String(fetchMock.mock.calls[0][0])).toContain('kind=entity&id=pluto');
  v.rerender(<EntityProducts entityId="other"/>);
  expect(screen.queryByRole('link',{name:'Amazonで購入する'})).toBeNull();expect(calls[0].signal?.aborted).toBe(true);
  await act(async()=>calls[1].resolve({ok:true,json:async()=>({products:[]})} as Response));
  await waitFor(()=>expect(screen.queryByText('関連アイテム')).toBeNull());
 }finally{fetchMock.mockRestore();}
});

it("テーマ内の商品一覧は選んだ地域の購入先があるカードだけを表示し、その詳しい情報へ開く",async()=>{
 const open=vi.fn();
 const japanese:ProductCardItem={...item,target:{kind:"entity",id:"webb",revision:1}};
 const american:ProductCardItem={...item,product:{...item.product,id:"us",displayName:{en:"American edition",ja:"米国向けの版"}},
  target:{kind:"record",id:"launch",revision:1},offer:{...item.offer!,productId:"us",marketplace:"US"}};
 const requests:{market:string;respond:()=>void}[]=[];
 const fetchMock=vi.spyOn(globalThis,"fetch").mockImplementation(url=>new Promise(resolve=>{
  const query=new URL(String(url),"https://plunode.net").searchParams;
  expect(query.get("associations")).toBe("1");
  const market=query.get("marketplace")!;
  requests.push({market,respond:()=>resolve(Response.json({products:[japanese,american].map(product=>product.offer?.marketplace===market
   ?product:{...product,offer:null,alternatives:[product.offer!]} )}))});
 }));
 uiLocale.current="en";
 try {
  render(<ThemeProductLinks theme={{id:"t",revision:1}} targets={[{kind:"entity",id:"webb",label:"Webb Telescope"},{kind:"record",id:"launch",label:"Launch"}]} onOpen={open}/>);
  await act(async()=>requests[0].respond());
  const select=screen.getByRole("combobox",{name:"Store region"}) as HTMLSelectElement;
  expect(select.value).toBe("US");
  expect(screen.queryByText("Webb calendar")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/American edition.*Launch/}));
  expect(open).toHaveBeenLastCalledWith("record","launch");
  fireEvent.change(select,{target:{value:"AU"}});
  expect(screen.getByRole("combobox",{name:"Store region"})).toBe(select);
  expect(screen.queryByText("American edition")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Loading…");
  await act(async()=>requests[1].respond());
  expect(screen.getByRole("combobox",{name:"Store region"})).toBe(select);
  expect(screen.getByRole("status").textContent).toBe("No purchase links are available for this region.");
  fireEvent.change(select,{target:{value:"JP"}});
  await act(async()=>requests[2].respond());
  expect(screen.queryByText("American edition")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Webb calendar.*Webb Telescope/}));
  expect(open).toHaveBeenLastCalledWith("entity","webb");
  expect(screen.queryByRole("link",{name:/Amazon/})).toBeNull();
  expect(requests.map(request=>request.market)).toEqual(["US","AU","JP"]);
 }finally{fetchMock.mockRestore();}
});

it('購入地域は保存済みの選択、接続元、ページの言語の順で決まる',async()=>{
 const fixture=(market:'JP'|'US'|'UK'|'AU'):ProductCardItem=>({...item,product:{...item.product,language:'und'},
  offer:{...item.offer!,marketplace:market}});
 const fetchMock=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>{
  const market=new URL(String(url),'https://example.com').searchParams.get('marketplace') as 'JP'|'US'|'UK'|'AU';
  return {ok:true,json:async()=>({products:[fixture(market)]})} as Response;
 });
 uiLocale.current='en';
 try{
  const english=render(<EntityProducts entityId="english-fallback"/>);
  await waitFor(()=>expect((screen.getByRole('combobox',{name:'Store region'}) as HTMLSelectElement).value).toBe('US'));
  expect(String(fetchMock.mock.calls[0][0])).toContain('marketplace=US');
  english.unmount();
  const australian=render(<PurchaseRegionProvider suggested="AU"><EntityProducts entityId="australian"/></PurchaseRegionProvider>);
  const select=await screen.findByRole('combobox',{name:'Store region'}) as HTMLSelectElement;
  expect(select.value).toBe('AU');
  expect([...select.options].map(option=>[option.value,option.label])).toEqual([
   ['JP','Japan'],['US','United States'],['UK','United Kingdom'],['AU','Australia'],
  ]);
  expect(screen.getByRole('link',{name:'IP Geolocation by DB-IP'})).toBeTruthy();
  fireEvent.change(select,{target:{value:'JP'}});
  await waitFor(()=>expect(localStorage.getItem(purchaseRegionKey)).toBe('JP'));
  expect(screen.queryByRole('link',{name:'IP Geolocation by DB-IP'})).toBeNull();
  australian.unmount();
  render(<PurchaseRegionProvider suggested="US"><EntityProducts entityId="another-theme"/></PurchaseRegionProvider>);
  await waitFor(()=>expect((screen.getByRole('combobox',{name:'Store region'}) as HTMLSelectElement).value).toBe('JP'));
  expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('marketplace=JP');
 }finally{fetchMock.mockRestore();}
});

it('選択地域で買える商品はページ言語にかかわらず購入欄に並ぶ',()=>{
 const edition=(id:string,language:string,marketplace:'JP'|'US'):ProductCardItem=>({
  ...item,product:{...item.product,id,title:id,displayName:undefined,language},
  offer:{...item.offer!,marketplace,productId:id},
 });
 const items=[
  edition('言語指定なし','und','US'),edition('日本語音声の映像','ja-JP','US'),edition('英語版の本','en-US','US'),
  edition('日本向けの本','en','JP'),
 ];
 const onMarket=()=>{};
 const view=render(<RelatedProducts items={items} market="US" onMarket={onMarket} en/>);
 const expected=['言語指定なし','日本語音声の映像','英語版の本'];
 expect(screen.getAllByRole('article').map(card=>card.getAttribute('aria-label'))).toEqual(expected);
 expect(screen.getAllByRole('link',{name:'Buy on Amazon'})).toHaveLength(3);
 expect(screen.queryByText('Editions in other languages')).toBeNull();
 expect(screen.queryByText('日本向けの本')).toBeNull();
 view.rerender(<RelatedProducts items={items} market="US" onMarket={onMarket} en={false}/>);
 expect(screen.getAllByRole('article').map(card=>card.getAttribute('aria-label'))).toEqual(expected);
});
