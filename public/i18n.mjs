// Display-only translations. The simulation and its source data are unchanged.
function pairs(lines) {
  return new Map(lines.trim().split('\n').map(line => {
    const [key, ...value] = line.trim().split(' ');
    return [key, value.join(' ')];
  }));
}
const places = pairs(`
上海虹桥 Shanghai Hongqiao
上海虹桥站 Shanghai Hongqiao Railway Station
三亚凤凰 Sanya Phoenix
乌鲁木齐天山 Ürümqi Tianshan
井冈山 Jinggangshan
兰州中川 Lanzhou Zhongchuan
北京大兴 Beijing Daxing
北京首都 Beijing Capital
北海福成 Beihai Fucheng
南宁吴圩 Nanning Wuxu
南昌昌北 Nanchang Changbei
厦门高崎 Xiamen Gaoqi
呼和浩特盛乐 Hohhot Shengle
大理凤仪 Dali Fengyi
天津滨海 Tianjin Binhai
太原武宿 Taiyuan Wusu
威海大水泊 Weihai Dashuibo
广州白云 Guangzhou Baiyun
成都双流 Chengdu Shuangliu
成都天府 Chengdu Tianfu
揭阳潮汕 Jieyang Chaoshan
昆明长水 Kunming Changshui
松山 Taipei Songshan
桂林两江 Guilin Liangjiang
武汉天河 Wuhan Tianhe
泉州晋江 Quanzhou Jinjiang
济南遥墙 Jinan Yaoqiang
深圳宝安 Shenzhen Bao'an
烟台蓬莱 Yantai Penglai
珠海金湾 Zhuhai Jinwan
福州长乐 Fuzhou Changle
羽田 Tokyo Haneda
腾冲驼峰 Tengchong Tuofeng
襄阳刘集 Xiangyang Liuji
西安咸阳 Xi'an Xianyang
贵阳龙洞堡 Guiyang Longdongbao
赣州黄金 Ganzhou Huangjin
郑州新郑 Zhengzhou Xinzheng
重庆江北 Chongqing Jiangbei
金浦 Seoul Gimpo
长沙黄花 Changsha Huanghua
青岛胶东 Qingdao Jiaodong
香港 Hong Kong
广州 Guangzhou
北京 Beijing
深圳 Shenzhen
三明 Sanming
上海南 Shanghai South
上海松江 Shanghai Songjiang
东莞南 Dongguan South
丽水 Lishui
义乌 Yiwu
九华山 Jiuhuashan
亳州南 Bozhou South
六安 Lu'an
兰州西 Lanzhou West
兰溪东 Lanxi East
北京南 Beijing South
千岛湖 Qiandaohu
南京 Nanjing
南京南 Nanjing South
南昌 Nanchang
南昌东 Nanchang East
南通 Nantong
厦门北 Xiamen North
合肥南 Hefei South
周口东 Zhoukou East
嘉兴南 Jiaxing South
大冶北 Daye North
大同南 Datong South
大连北 Dalian North
天津西 Tianjin West
太原南 Taiyuan South
太湖南 Taihu South
婺源 Wuyuan
宁波 Ningbo
安庆 Anqing
宜昌东 Yichang East
宜昌北 Yichang North
宣城 Xuancheng
宿松东 Susong East
常州北 Changzhou North
平阳 Pingyang
庐江西 Lujiang West
延安 Yan'an
徐州东 Xuzhou East
成都东 Chengdu East
扬州 Yangzhou
扬州东 Yangzhou East
无锡东 Wuxi East
昆明南 Kunming South
景德镇北 Jingdezhen North
杭州东 Hangzhou East
杭州西 Hangzhou West
桐城东 Tongcheng East
横店 Hengdian
武汉 Wuhan
汉口 Hankou
江山 Jiangshan
江阴 Jiangyin
沈阳 Shenyang
河源东 Heyuan East
泰州 Taizhou
泸州 Luzhou
洛阳龙门 Luoyang Longmen
济南 Jinan
济南东 Jinan East
济南西 Jinan West
淮南南 Huainan South
淮安东 Huai'an East
深圳北 Shenzhen North
温州北 Wenzhou North
温州南 Wenzhou South
湖州东 Huzhou East
濮阳东 Puyang East
烟台 Yantai
界首南 Jieshou South
盐城 Yancheng
石家庄 Shijiazhuang
福州 Fuzhou
芜湖 Wuhu
苍南 Cangnan
蚌埠南 Bengbu South
衢州 Quzhou
襄阳东 Xiangyang East
西安北 Xi'an North
赣榆 Ganyu
运城北 Yuncheng North
连云港 Lianyungang
郑州东 Zhengzhou East
重庆北 Chongqing North
金坛 Jintan
铜陵 Tongling
银川 Yinchuan
长春西 Changchun West
长沙南 Changsha South
长治东 Changzhi East
阜阳西 Fuyang West
雄安 Xiong'an
青岛 Qingdao
青岛北 Qingdao North
香港西九龙 Hong Kong West Kowloon
黄山北 Huangshan North
黄山西 Huangshan West
龙岩 Longyan
`);
export function place(value, en = true) {
  return en ? places.get(value) ?? value : value;
}
const terms = pairs(`
晴天 Clear
晴 Clear
多云 Cloudy
阴 Overcast
小雨 Light rain
中雨 Moderate rain
大雨 Heavy rain
雾 Fog
霾 Haze
催促登机 Final call
到达 Arrived
取消 Cancelled
延误预警 Possible delay
提前取消 Cancelled in advance
正在登机 Boarding
登机结束 Boarding closed
计划 Scheduled
起飞 Departed
中国东方航空-云锦东方 China Eastern · Yunjin special livery
云锦东方 Yunjin special livery
春秋航空标准涂装 Spring Airlines standard livery
闪耀中国红 Shining China Red
复兴号 Fuxing
智能动车组 Smart EMU
和谐号 Hexie
静音车厢 Quiet carriage
老年优惠 Senior fare available
`);
export const localized = (value, en = true) => en ? terms.get(value) ?? value : value;
export const phase = {approach:'On approach',rollout:'Landing rollout',taxiIn:'Taxiing to gate',parked:'At stand',push:'Pushing back',start:'Starting engines',taxiOut:'Taxiing out',hold:'Holding short',lineup:'Lining up',roll:'Takeoff roll',climb:'Initial climb'};
export const lines = {jh:'Beijing–Shanghai HSR',hn:'Shanghai–Nanjing intercity',hk:'Shanghai–Hangzhou HSR',hs:'Shanghai–Suzhou–Huzhou HSR'};
export const airlines = {MU:'China Eastern Airlines',FM:'Shanghai Airlines','9C':'Spring Airlines',HO:'Juneyao Air',CA:'Air China',CZ:'China Southern Airlines',MF:'XiamenAir',SC:'Shandong Airlines',HX:'Hong Kong Airlines',ZH:'Shenzhen Airlines',HU:'Hainan Airlines',TV:'Tibet Airlines',OZ:'Asiana Airlines',BR:'EVA Air',KN:'China United Airlines',NH:'ANA',JL:'Japan Airlines',KE:'Korean Air',CI:'China Airlines',B7:'UNI Air',NX:'Air Macau',G5:'China Express Airlines'};
