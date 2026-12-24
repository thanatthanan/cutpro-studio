// ============================================================
// คำที่ใช้ค้นหาช็อต: คำไทย → คำอังกฤษในคำบรรยายภาพ + ป้ายฉากของ macOS
// แถวละเรื่อง: 'คำไทย คั่นด้วยจุลภาค | คำอังกฤษ | ป้ายของ macOS | ตัวหนังสือที่เห็นในภาพ (เช่น ป้ายตู้ชาร์จ)'
// คำไทยมีคำที่ระบบถอดเสียงฟังเพี้ยนบ่อยอยู่ด้วย (ทางชั้น = ทางชัน · ออโรส = ออฟโรด)
// คำอังกฤษเทียบทั้งคำ (ลงท้าย * = ขึ้นต้นด้วย) · ป้ายลงท้าย ? = บอกใบ้อ่อน ๆ ไม่นับเต็ม
// ============================================================
const ROWS = `
รถ,รถยนต์,รถคันนี้,รถไฟฟ้า | car*,suv*,vehicle*,truck*,jeep*,van,vans,pickup*,land rover,defender,bronco | automobile,car,suv,jeep,van,truck,vehicle
v23,วี23,รถเรา,รถขาว,รถสีขาว,ทรงกล่อง,ภายนอกรถ,chery,เชอรี่ | white suv,white jeep,white land rover,white ford,white van,white car,white vehicle,white electric vehicle,white chery,white chevrolet,white truck,white pickup,chery | suv?,jeep?,automobile?
ชาร์จ,ชาร์ต,ชาร์จรถ,ชาร์จไฟ,ev,ที่ชาร์จ,ตู้ชาร์จ,สถานีชาร์จ,หัวชาร์จ,จุดชาร์จ,ชาร์จนอกบ้าน,ชาร์จที่บ้าน,ชาร์จบ้าน | charging,charger*,ev station,charge port,plugged in,charging station,electric vehicle station,plugging | | quickcharge,evstation,evcharg,peavolta,elexa,kwh,การชาร,ชารจ,อัดประจุ
ค่าไฟ,ค่าไฟฟ้า,ค่าชาร์จ,หน่วยละ | charging,charger*,ev station,charging station,electric vehicle station,electric meter*,electricity bill* | receipt | quickcharge,evstation,evcharg,peavolta,elexa,kwh,การชาร,ชารจ
ปั๊ม,ปั๊มน้ำมัน,เติมน้ำมัน,น้ำมัน | gas station*,petrol station*,fuel pump*,gas pump*,fuel station*,refuel* | | gasohol,diesel,ดีเซล,แก๊สโซฮอล์
ขับรถ,ขับ,หน้ารถ,มุมคนขับ,เดินทาง,ขับทางไกล,นั่งรถ | driving,drives,dashboard view,windshield,behind the wheel,highway,winding | dashboard,road_other,road?
ถนน,ทางหลวง,ไฮเวย์,มอเตอร์เวย์,ทางด่วน,เลน | highway*,road,roads,roadside,street*,motorway*,expressway*,freeway*,overpass* | road,road_other,street,crosswalk
ทางดิน,ลูกรัง,ออฟโรด,ออโรส,อ๊อฟโรด,ทางอ๊อฟ,ทางขรุขระ,โคลน,ลุยโคลน,ทางชัน,ทางชั้น,ลาดชัน,ชันมาก,ขับ 4,ขับ4,ขับสี่,โหมดขับ,4wd,awd,ลุยน้ำ | dirt road*,dirt track*,off-road*,offroad*,mud*,gravel*,unpaved,trail*,rugged,stuck | dirt_road,trail
ทางโค้ง,ขึ้นเขา,ลงเขา,ทางเขา,โค้ง | winding,curv*,mountain road*,hilly road*,hairpin* | hill?
รถติด,การจราจร | traffic,congest*,bumper | traffic_light
ในเมือง,ขับในเมือง,เมือง,ตึก,อาคาร | city*,urban,downtown,building*,skyscraper*,skyline | building,cityscape,skyscraper,street?
สะพาน | bridge*,overpass* | bridge
อุโมงค์ | tunnel* | tunnel
ป้าย,ป้ายบอกทาง,ป้ายอุทยาน,ทางเข้า | sign,signs,signpost*,signboard*,billboard*,entrance | sign,street_sign,billboards,banner
จอดรถ,ที่จอดรถ,ลานจอด,ลานจอดรถ,จอด | parked,parking* | parking_lot
ในรถ,ภายในรถ,ห้องโดยสาร,เบาะ,เบาะหลัง,แถวหลัง,ที่นั่ง | inside a car,inside a dark car,inside a vehicle,inside the car,car interior,vehicle interior,interior of,passenger*,backseat*,back seat*,seatbelt*,inside a white,inside a tesla,inside a dark suv,car seat* | seat,car_seat,dashboard
จอ,หน้าจอ,จอกลาง,จอรถ,แผนที่,นำทาง,gps,ระบบเตือน | touchscreen*,infotainment,navigation,display*,screen*,map,maps | dashboard,screenshot,map
พวงมาลัย,คอนโซล,แผงหน้าปัด | steering wheel*,dashboard*,console* | dashboard
ความเร็ว,เข็มไมล์,เลขไมล์,ระยะทาง,กี่กิโล | speedometer*,odometer*,speed of,instrument cluster* | tachometer,dashboard?
ท้ายรถ,ฝาท้าย,หลังรถ,พื้นที่ท้ายรถ,ที่เก็บของ,เก็บของ,ขนของ | trunk*,cargo*,tailgate*,rear door*,hatch*,boot,open rear | luggage,suitcase,container?
หลังคารถ,บนหลังคา,แร็ค,แร็คหลังคา,กล่องหลังคา,กล่องบนหลังคา | roof rack*,roof box*,rooftop* |
ล้อ,ยาง,ยางรถ,ล้อแม็ก,เบรก | wheel*,tire*,tyre*,rim,rims,brake* | wheel,tire,rim
ล้างรถ,ฉีดน้ำ | car wash*,washing* |
กล้องรอบคัน,กล้องหลัง,กล้องหน้ารถ,กล้องติดรถ | dash cam*,dashcam*,rear camera*,backup camera*,car camera* | camera
ไฟท้าย,ไฟหน้า,ไฟรถ,ไฟตัดหมอก,ไฟสูง,ไฟเลี้ยว | taillight*,tail light*,headlight*,brake light*,turn signal*,fog light* |
กระจก,กระจกรถ,กระจกข้าง,กระจกมองหลัง | mirror*,rearview,rear-view,rear view |
ที่ปัดน้ำฝน | wiper*,rain* |
หน้าต่าง | window* | window,raw_glass?
ซ่อมรถ,เคลม,ประกัน,เช็กระยะ,เช็คระยะ,ศูนย์,อู่ | mechanic*,garage*,workshop*,car repair*,repair shop*,service center*,car lift*,hood | garage
ซ่อม,ติดตั้ง,ประกอบ,ใส่ | install*,repair*,fixing,assembl*,mounting,attaching | tool
นอน,ที่นอน,เตียง,หลับ,หมอน,ผ้าห่ม,ค้างคืน | bed,beds,sleep*,lying,mattress*,pillow*,blanket*,bedroom,resting | bed,bedding,pillow,bedroom
เต็นท์,กางเต็นท์,ฟลายชีท,ทาร์ป,กันสาด | tent,tents,tarp*,canopy,canopies,awning* | tent
แคมป์,แคมป์ปิ้ง,แคมปิ้ง,ตั้งแคมป์,ลานกางเต็นท์,กลางป่า,คาร์แคมป์,จุดแคมป์,เคมป์ | camp,camping,campsite*,campground*,campfire* | camping,tent,folding_chair
เก้าอี้,เก้าอี้สนาม | chair*,seated,bench* | folding_chair,chair,bench,stool
โต๊ะ | table*,desk* | table,desk
ทำอาหาร,ทำกับข้าว,หุงข้าว,ผัด,ต้ม,ทอด,ปิ้งย่าง,ย่าง,หมูกระทะ,หม้อ,กระทะ,เตา,เตาไฟฟ้า,หม้อหุงข้าว,หั่น | cook*,grill*,stove*,frying,pan,pans,pot,pots,chopp*,cutting,slicing,preparing,barbecue*,kitchen*,skewer* | pot_cooking,stove,grill,pan,cutting_board,cookware,steamer_cookware,kettle,rotisserie,stir_fry?
กินข้าว,กินอาหาร,ทานข้าว,ทานอาหาร,กิน,มื้อเช้า,มื้อเย็น,ข้าวเช้า | eating,eat,meal*,lunch,dinner,breakfast,dining | chopsticks?,plate?,tableware?
อาหาร,กับข้าว,ของกิน,เมนู,อร่อย,จาน | food*,dish*,meal*,plate*,soup*,rice,noodle*,seafood,chicken,meat,vegetable*,curry,salad* | food,soup,plate,bowl,stir_fry,seafood,meat,vegetable,rice,curry,salad
ร้านอาหาร,ร้านข้าว | restaurant*,diner*,eatery | restaurant
กาแฟ,คาเฟ่,ร้านกาแฟ | coffee*,cafe*,café*,espresso*,latte*,cocoa,hot chocolate,mug* | coffee,mug,cup?
เครื่องดื่ม,ดื่ม,น้ำดื่ม,แก้ว,ขวด | drink*,beverage*,cup,cups,mug*,bottle*,glass of,tumbler* | drink,cup,mug,bottle,drinking_glass,jug
กุ้ง,กุ้งแม่น้ำ | shrimp*,prawn*,crawfish*,crayfish*,lobster* | lobster,shellfish,shellfish_prepared
ปู,หอย | crab*,shellfish*,clam*,mussel*,oyster* | crab,shellfish,clam,mussel,oyster
ปลา | fish,fishes | fish,seabass,tuna
หมู,เนื้อ,ไก่,สเต๊ก | pork,beef,meat*,steak*,chicken*,sausage*,bacon | meat,steak,sausage,grilled_chicken,fried_chicken
ผลไม้,ทุเรียน,มะม่วง | fruit*,durian*,mango*,banana*,watermelon* | fruit,durian,mango,banana,watermelon
ก๋วยเตี๋ยว,เส้น,ราเมน | noodle*,ramen | ramen,pasta,soup?
ขนม,ของหวาน,เค้ก,ไอศกรีม | dessert*,cake*,ice cream*,pastry,snack* | dessert,cake,ice_cream,pastry
ทะเล,ชายหาด,หาด,หาดทราย,คลื่น,ริมทะเล,ชายทะเล | sea,seaside,ocean*,beach*,shore*,waves,coast* | ocean,beach,shore,sand?
เกาะ | island* | island
เรือ | boat*,ship*,ferry,yacht*,pier* | boat,sailboat,speedboat,rowboat,watercraft,pier
วาฬ,ปลาวาฬ | whale* | whale,cetacean
น้ำตก | waterfall*,water fall*,cascade* | waterfall
แม่น้ำ,ลำธาร,ลำห้วย,คลอง,ริมน้ำ | river*,stream*,creek*,canal*,riverside | river,creek,waterways,water_body?
ทะเลสาบ,อ่างเก็บน้ำ,เขื่อน,บึง,สระ | lake*,reservoir*,dam,dams,pond* | lake,dam,water_body?
น้ำ | water,river*,lake*,stream* | water,water_body
ภูเขา,เขา,ดอย,ยอดเขา,ภู,สันเขา,หน้าผา | mountain*,hill,hills,peak*,ridge*,cliff* | mountain,hill,cliff
หมอก,ทะเลหมอก | fog*,mist*,haze,hazy | haze
ฝน,ฝนตก,พายุ,เปียก | rain*,wet,storm* | storm,thunderstorm
ร่ม,กางร่ม | umbrella*,parasol* | umbrella
ฟ้า,ท้องฟ้า,เมฆ,ฟ้าใส | sky,skies,cloud* | sky?,blue_sky,cloudy
พระอาทิตย์,พระอาทิตย์ขึ้น,พระอาทิตย์ตก,ตอนเช้า,ตอนเย็น,แสงเย็น,แสงเช้า,เช้า,เย็น | sunset*,sunrise*,dusk,dawn,golden hour,twilight,morning,evening | sunset_sunrise,sun
กลางคืน,ตอนกลางคืน,ดึก,มืด,คืน | night*,dark sky,after dark | night_sky
ดาว,ทางช้างเผือก,ดูดาว | stars,starry,milky way | celestial_body,celestial_body_other
พระจันทร์ | moon* | moon
ป่า,ต้นไม้,ธรรมชาติ,อุทยาน,อุทยานแห่งชาติ,ป่าไม้,ในป่า | forest*,wood,woods,wooded,tree,trees,jungle*,nature,national park* | forest,tree,jungle,vegetation?,foliage?
ดอกไม้ | flower*,blossom*,orchid*,garland* | flower,blossom,bouquet,flower_arrangement,orchid
ทุ่งนา,ทุ่งหญ้า,ทุ่ง,นา,ไร่,สนามหญ้า | rice field*,field*,meadow*,farmland*,grassy,grassland*,lawn* | rice_field,agriculture,farm,grass?
สวน,สวนสาธารณะ | garden*,park,orchard*,plantation* | garden,park,orchard
สัตว์,สัตว์ป่า | animal*,wildlife | animal,mammal
ช้าง | elephant* | elephant
กวาง | deer | deer
ลิง | monkey*,macaque* |
นก | bird,birds | bird,gull,pigeon,heron
หมา,สุนัข | dog,dogs,puppy,puppies | dog,canine
แมว | cat,cats,kitten* | cat,feline
วัว,ควาย | cow,cows,buffalo*,cattle | cow
วัด,โบสถ์,ไหว้พระ,ทำบุญ,พระพุทธรูป,เจดีย์,ศาล,ศาลเจ้า | temple*,shrine*,buddha*,buddhist,pagoda*,offering*,religious,worship* | statue?
พระ,พระสงฆ์ | monk*,buddha* |
รูปปั้น,อนุสาวรีย์ | statue*,sculpture*,monument* | statue,monument
ตลาด,ตลาดนัด,ถนนคนเดิน,แผงลอย,ร้านค้า,ซื้อของ,ช้อป | market*,stall,stalls,vendor*,shop,shops,store*,shopping | interior_shop,storefront,shopping_cart
คนเยอะ,ฝูงชน,คนแน่น | crowd*,group of people,many people,people gather* | crowd
คน,ผู้คน | person,people,man,men,woman,women,tourist*,couple | people,adult
ผู้หญิง,แฟน,ภรรยา | woman,women,girl*,female | people?
ผู้ชาย | man,men,boy*,male | people?
เด็ก,ลูก,ครอบครัว | child*,kid,kids,family,boy*,girl* | child,baby
พูด,พูดหน้ากล้อง,รีวิว,vlog,แนะนำตัว,เล่า,คนพูด,เล่าประสบการณ์ | speaking,speaks,talking,talks,appearing to speak,presenting,at the camera,microphone* | microphone?
เซลฟี่,ถ่ายรูป,โพสท่า,ยิ้ม,ถ่ายรูปคู่ | selfie*,pose*,posing,smiling,taking photo*,taking a photo,at the camera |
เดิน,เดินป่า,เดินขึ้นเขา,ปีนเขา,ขึ้นบันได | walk*,hik*,trek*,climbing,ascending | hiking,trail,stairs?
บันได | stair*,steps,ladder* | stairs
จักรยาน,ปั่นจักรยาน | bicycle*,bike,bikes,cycling,cyclist* | bicycle,cycling
มอเตอร์ไซค์,มอไซค์,มอไซค์ไฟฟ้า,สกู๊ตเตอร์ | motorcycle*,motorbike*,scooter* | motorcycle,scooter
รถไฟ,สถานีรถไฟ | train,trains,railway*,railroad* | train,train_real,railroad,train_station
รถบรรทุก,กระบะ | truck*,pickup*,lorry | truck,semi_truck
เครื่องบิน,สนามบิน | airplane*,aircraft*,airport*,plane | airplane,aircraft,airport
บ้าน,ที่บ้าน | house*,home,garage*,living room* | house_single,living_room,garage
โรงแรม,รีสอร์ท,ห้องพัก,ที่พัก | hotel*,resort*,guest room*,bedroom* | bedroom,bed
ห้อง,ในห้อง,ในบ้าน | room,rooms,indoor*,inside a room | interior_room
ห้องน้ำ,อาบน้ำ | bathroom*,toilet*,shower*,restroom* | bathroom,bathroom_room,toilet_seat,shower
ห้องครัว,ครัว | kitchen* | kitchen,kitchen_room
คอม,คอมพิวเตอร์,โน้ตบุ๊ก,โน๊ตบุ๊ค,แล็ปท็อป,ทำงาน,โต๊ะทำงาน | laptop*,computer*,desk,keyboard*,monitor*,working on | laptop,computer,computer_keyboard,computer_monitor,desk
มือถือ,โทรศัพท์,แอป | phone,phones,smartphone*,cell phone* | phone
กล้อง,ถ่ายวิดีโอ,ขาตั้งกล้อง,โดรน | camera on,tripod*,drone*,filming,gimbal* | camera,tripod,drone_machine
ไฟ,หลอดไฟ,แสงไฟ,โคมไฟ,ไฟฉาย | light,lights,lamp*,lantern*,led,flashlight* | light,lamp,light_bulb,lantern,flashlight
พัดลม | fan,fans | electric_fan
แอร์,เครื่องปรับอากาศ,เปิดแอร์,แอร์หลัง | air condition*,ac unit*,air vent*,vent,vents,cooler*,portable ac | appliance?
ตู้เย็น,กล่องเย็น,ตู้แช่ | refrigerator*,fridge*,cooler*,ice box* | refrigerator
เครื่องใช้ไฟฟ้า,ปลั๊ก,สายไฟ,เสียบไฟ,เสียบปลั๊ก,ปลั๊กไฟ,v2l,ไฟบ้าน,ใช้ไฟ,สายชาร์จ | cable*,cord*,plug*,outlet*,power strip*,extension*,appliance*,adapter*,power station* | cord,appliance,electric_fan?
แบต,แบตเตอรี่ | battery,batteries,charging,charger*,ev station,charging station | | quickcharge,evstation,evcharg,kwh
พาวเวอร์แบงค์,แบตสำรอง | power bank*,power station*,portable charger* |
แกะกล่อง,กล่อง,พัสดุ,เปิดกล่อง | unbox*,unpack*,box,boxes,package*,packaging,cardboard | cardboard_box,carton,container?
สินค้า,อุปกรณ์,ของ,ของใช้,แกดเจ็ต | device*,gadget*,product*,equipment,gear,accessor* | consumer_electronics
เครื่องมือ,สว่าน,ไขควง,ประแจ | tool,tools,drill*,screwdriver*,wrench*,saw,hammer* | tool,screwdriver,wrench,power_saw,hammer,toolbox
ช่าง,งานช่าง,ก่อสร้าง,ทำตู้,ยิปซั่ม,ยิปซัม,ฝ้า,โครง,ต่อเติม,ผนัง,diy | construct*,drywall*,framing,metal frame*,metal ceiling*,ceiling*,worker*,plaster*,renovat*,carpent* | closet?,cabinet?
ทาสี,สี,แปรง | paint*,brush* | paintbrush
กองไฟ,ก่อไฟ,ไฟไหม้ | campfire*,bonfire*,flame*,fire | fire,flame,embers,fireplace
คอนเสิร์ต,เวที,งานแสดง,การแสดง,งานอีเวนต์,งาน,อีเวนต์ | concert*,stage*,performance*,event*,exhibition*,booth*,festival* | concert,performance,entertainer
ถ้ำ | cave* | cave
หิน,โขดหิน,ก้อนหิน | rock,rocks,rocky,boulder*,stone* | rocks,megalith
สวนสนุก,ชิงช้าสวรรค์ | amusement park*,ferris wheel*,roller coaster* | amusement_park,ferris_wheel,carousel,rollercoaster
สระว่ายน้ำ,ว่ายน้ำ,เล่นน้ำ | swimming*,pool,pools,swim* | pool,swimming
ตกปลา | fishing | fishing
พายเรือ,คายัค,ล่องแพ,แพ | kayak*,canoe*,paddl*,raft* | kayak,canoe,rafting
ดำน้ำ,ใต้น้ำ | snorkel*,scuba,diving,underwater | snorkeling,scuba,underwater
วิว,จุดชมวิว,ทิวทัศน์,วิวสวย | view of,viewpoint*,scenic,landscape*,panoramic,overlook* | mountain?,hill?,ocean?
มุมสูง,ภาพมุมสูง | aerial*,overhead,from above,bird's eye,high angle | cityscape?
ใกล้,ระยะใกล้,โคลสอัป | close-up*,close up* |
เงิน,ราคา,ค่าใช้จ่าย,จ่ายเงิน,บิล | money,cash,bill,bills,receipt*,payment*,price* | currency,money,receipt,credit_card
เอกสาร,กระดาษ,หนังสือ | document*,paper,papers,book,books,signing | document,book,printed_page
นาฬิกา | watch,clock* | watch,clock
เสื้อผ้า,เสื้อ,หมวก | shirt*,hat,hats,cap,clothing | clothing,hat,jacket
ฝุ่น,กรองอากาศ | dust*,filter* |
จุดพัก,จุดพักรถ,ที่พักริมทาง | rest area*,rest stop*,service area* | parking_lot?
สีขาว,ขาว | white |
สีดำ,ดำ | black |
สีแดง,แดง | red |
สีเขียว,เขียว | green |
สีฟ้า,สีน้ำเงิน,น้ำเงิน | blue |
สีเหลือง,เหลือง | yellow |
สีส้ม,ส้ม | orange |
สีชมพู,ชมพู | pink |
`;

/** ตัดช่องว่างและวรรณยุกต์ ให้ตัวหนังสือที่อ่านจากภาพเพี้ยนนิดหน่อยยังเจอ */
export const loose = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s_\-.,"'()|/:]+/g, '')
    .replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '');

const list = (s = '') => s.split(',').map((x) => x.trim()).filter(Boolean);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** คำอังกฤษหลายคำ → regex เดียว เทียบทั้งคำ */
export const wordsRegex = (words) =>
  words.length ? new RegExp(`\\b(?:${words.map((w) => (w.endsWith('*') ? `${escape(w.slice(0, -1))}[a-z-]*` : escape(w))).join('|')})\\b`, 'i') : null;

export const CONCEPTS = ROWS.trim()
  .split('\n')
  .map((row) => row.split('|'))
  .map(([thai, english, labels, text]) => ({
    thai: list(thai).map((w) => w.toLowerCase()),
    english: wordsRegex(list(english)),
    labels: list(labels).map((l) => (l.endsWith('?') ? [l.slice(0, -1), 0.45] : [l, 1])),
    text: list(text).length ? new RegExp(list(text).map((t) => escape(loose(t))).join('|')) : null,
  }));

/** คำที่ไม่มีภาพ แต่มีชื่อของสิ่งอื่นซ่อนอยู่ข้างใน (คอมเมนต์ ไม่ใช่ คอม) */
export const NO_PICTURE = 'คอมเมนต์ คอมเมนท์ คอมเม้นท์ คอมเม้น ในตลาด ตลาดรถ ครอบคลุม ประกอบด้วย ประกอบกับ'.split(' ');

/**
 * คำที่พิมพ์ค้นได้ แต่ในประโยคพูดมักหมายถึงอย่างอื่น ("เขา" = คน · "ของ" = เป็นเจ้าของ · "กิน" พลังงาน)
 * ตอนเสนอช็อตจากคำพูดจึงข้ามไป ใช้เฉพาะเมื่ออยู่ในคำที่ยาวกว่า เช่น ขึ้นเขา ของกิน กินข้าว
 */
export const VAGUE_IN_SPEECH = new Set(
  ('รถ รถยนต์ รถคันนี้ รถไฟฟ้า ขับ น้ำ ไฟ ของ ของใช้ งาน สี พูด เล่า คน ผู้คน ใส่ กิน เดิน เขา ภู ลูก แพ เกาะ นา ไร่ คืน เย็น เช้า มืด แก้ว ขวด เส้น ศาล โครง จาน ฟ้า สวน ปู หอย ปลา หมู เนื้อ ไก่ ' +
    'แปรง ผนัง ฝ้า ห้อง กล้อง พระ ใกล้ จอ จอด เมือง ตึก ยาง ศูนย์ ประกัน เสื้อ เส้น สระ ต้ม ทอด หั่น เตา หม้อ ลิง นก กวาง วัว หมา ดาว เรือ ถ้ำ หิน เงิน แอป อุปกรณ์ สินค้า ทำงาน ในห้อง ราคา ช่าง ประกอบ ดื่ม ' +
    'ขาว ดำ แดง เขียว น้ำเงิน เหลือง ส้ม ชมพู สีขาว สีดำ สีแดง สีเขียว สีฟ้า สีน้ำเงิน สีเหลือง สีส้ม สีชมพู').split(' ')
);
