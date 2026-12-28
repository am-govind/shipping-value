"""Seed tehsils/talukas and key villages across major Indian districts.

Revision ID: b2d5f9c38e02
Revises: a1c4e8b29d01
Create Date: 2026-11-27
"""

import uuid
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "b2d5f9c38e02"
down_revision = "a1c4e8b29d01"
branch_labels = None
depends_on = None

# (state_name, district_name, {tehsil_name: [villages/localities...]})
TEHSILS_AND_VILLAGES: list[tuple[str, str, dict[str, list[str]]]] = [
    # ---- Haryana (All 22 districts) ----
    ("Haryana", "Ambala", {
        "Ambala": ["Ambala Cantt", "Ambala City", "Babyal", "Baldev Nagar", "Boh", "Jandli", "Kalarheri", "Saha"],
        "Barara": ["Adhoya", "Barara", "Dosarka", "Mullana", "Sohana", "Ugala"],
        "Naraingarh": ["Bakhtua", "Bari Bassi", "Kala Amb", "Naraingarh", "Patwi", "Shahzadpur"],
        "Saha": ["Bihta", "Dhurala", "Kalpi", "Kesri", "Saha", "Tepla"],
    }),
    ("Haryana", "Bhiwani", {
        "Bawani Khera": ["Alakhpura", "Bawani Khera", "Jatu Lohari", "Kungar", "Pur", "Siwana"],
        "Bhiwani": ["Bamla", "Bhiwani", "Chang", "Devsar", "Dinod", "Kharak", "Ninan", "Palwas", "Tigrana"],
        "Loharu": ["Barwas", "Dighawa Jattan", "Gagarwas", "Loharu", "Sohansara"],
        "Siwani": ["Barwa", "Ghanghala", "Gurera", "Jhumpa", "Siwani"],
        "Tosham": ["Bapora", "Dhani Mahu", "Khanak", "Miran", "Nigana", "Tosham"],
    }),
    ("Haryana", "Charkhi Dadri", {
        "Badhra": ["Badhra", "Berla", "Dagroli", "Dalawas", "Jhojhu Kalan", "Kadma"],
        "Charkhi Dadri": ["Achiana", "Atela Kalan", "Baund Kalan", "Charkhi", "Charkhi Dadri", "Imlota", "Kalyana", "Ranila", "Sanwar"],
    }),
    ("Haryana", "Faridabad", {
        "Ballabgarh": ["Atali", "Ballabgarh", "Chhainsa", "Dayalpur", "Jawan", "Mohna", "Pali", "Sihi", "Tigaon"],
        "Faridabad": ["Anangpur", "Ankhir", "Badkhal", "Bhatola", "Dabua", "Faridabad", "Kheri Kalan", "Mawai", "Neharpar", "Sarai Khawaja"],
        "Badkhal": ["Badkhal", "Bhakri", "Gothra Mohbtabad", "Lakkarpur", "Mewla Maharajpur", "Surajkund"],
    }),
    ("Haryana", "Fatehabad", {
        "Fatehabad": ["Badopal", "Bhattu Kalan", "Bhuna", "Dhangar", "Fatehabad", "Gorakhpur", "Kirdhan"],
        "Ratia": ["Aherwan", "Alika", "Babanpur", "Lali", "Ratia", "Ratta Khera"],
        "Tohana": ["Bhimewala", "Dangra", "Himmatpura", "Jamalpur Sheikhan", "Kulan", "Tohana"],
    }),
    ("Haryana", "Gurugram", {
        "Badshahpur": ["Badshahpur", "Bhondsi", "Dhumaspur", "Ghamroj", "Kadarpur", "Maidawas", "Naya Gaon", "Teekli", "Ullahawas"],
        "Farrukhnagar": ["Basunda", "Budhera", "Chandpur", "Farrukhnagar", "Garhi Harsaru", "Joniawas", "Khentawas", "Sultanpur"],
        "Gurugram": ["Bajghera", "Chakkarpur", "Daultabad", "Dhanwapur", "Dundahera", "Ghata", "Kadipur", "Kherki Daula", "Sukhrali", "Wazirabad"],
        "Manesar": ["Bhangrola", "Kasan", "Khoh", "Manesar", "Nakhrola", "Naurangpur", "Pachgaon", "Shikohpur"],
        "Pataudi": ["Bhora Kalan", "Bilaspur", "Hailey Mandi", "Jatauli", "Pataudi", "Pathreri"],
        "Sohna": ["Abheypur", "Alipur", "Damdama", "Ghamroj", "Kherla", "Lakhuwas", "Rojka Meo", "Sohna"],
    }),
    ("Haryana", "Hisar", {
        "Adampur": ["Adampur", "Chuli Bagrian", "Jakhod Khera", "Kherampur", "Mandi Adampur", "Siswal"],
        "Barwala": ["Bado Patti", "Barwala", "Bhanbhori", "Daulatpur", "Kharak Punia", "Sarsod"],
        "Hansi": ["Bhatla", "Dhana Kalan", "Hansi", "Jamawari", "Kheri Gagan", "Sorkhi", "Umra"],
        "Hisar": ["Balsamand", "Chaudharywas", "Dabra", "Gangwa", "Hisar", "Kaimri", "Ladwa", "Mangali", "Satrod"],
        "Narnaund": ["Bass", "Kapro", "Koth Kalan", "Mirchpur", "Narnaund", "Petwar"],
    }),
    ("Haryana", "Jhajjar", {
        "Bahadurgarh": ["Asaudha", "Bahadurgarh", "Chhara", "Jakhoda", "Kanonda", "Kassar", "Nuna Majra", "Rohad", "Sankhol"],
        "Beri": ["Beri", "Bhagalpuri", "Chhochhi", "Dhandhlan", "Dighal", "Dujana", "Paharipur"],
        "Jhajjar": ["Bhadani", "Dadanpur", "Dawla", "Jhajjar", "Kabulpur", "Kulana", "Machhrauli", "Silani"],
        "Matanhail": ["Bahu", "Birol", "Chhuchhakwas", "Jharli", "Kosli", "Matanhail", "Sasroli"],
    }),
    ("Haryana", "Jind", {
        "Alewa": ["Alewa", "Dhatrath", "Nagura", "Pegan", "Shamdo"],
        "Jind": ["Ahirka", "Bibipur", "Intal Kalan", "Jind", "Julana", "Kandela", "Kinana", "Pindara"],
        "Julana": ["Brahmanwas", "Deorar", "Gatauli", "Julana", "Karsola", "Malvi"],
        "Narwana": ["Dablain", "Danoda Kalan", "Dhamtan Sahib", "Kalwan", "Narwana", "Uchana"],
        "Safidon": ["Anta", "Didwara", "Hatt", "Muana", "Pillukhera", "Safidon"],
    }),
    ("Haryana", "Kaithal", {
        "Dhand": ["Bandrana", "Chandlana", "Dhand", "Jadaula", "Kaul", "Kheri Matarwa", "Pabnawa", "Solumajra"],
        "Fatehpur Pundri": ["Bakal", "Dussain", "Fatehpur", "Habri", "Kakaut", "Pai", "Pundri", "Sakra"],
        "Guhla": ["Agondh", "Bhagal", "Cheeka", "Guhla", "Harigarh Kingan", "Kharak", "Khushal Majra", "Tatiana"],
        "Kaithal": ["Deohra", "Geong", "Jagdishpura", "Kaithal", "Keorak", "Kheri Sheru", "Khanpur", "Mundh", "Nauch", "Padla", "Sajuma", "Titram"],
        "Kalayat": ["Batta", "Chausala", "Kailram", "Kalayat", "Kamalpur", "Kharak Pandwa", "Kolekhan", "Mator", "Simla"],
        "Rajound": ["Birthe Bahri", "Kithana", "Kotra", "Nandgarh", "Rajound", "Rohera", "Songri"],
        "Siwan": ["Dholera", "Ferozpur", "Gohran", "Kangthali", "Kheri Gulam Ali", "Lander Keema", "Polad", "Siwan"],
    }),
    ("Haryana", "Karnal", {
        "Assandh": ["Alawala", "Assandh", "Ballah", "Jaisinghpura", "Munak", "Salwan"],
        "Gharaunda": ["Arainpura", "Bahlolpur", "Barsat", "Gharaunda", "Kohand", "Kutel"],
        "Indri": ["Bhadson", "Chaugama", "Garhi Birbal", "Indri", "Kheri Man Singh", "Nissing"],
        "Karnal": ["Baldi", "Baragaon", "Jundla", "Kailash", "Karnal", "Kunjpura", "Madhuban", "Taraori"],
        "Nilokheri": ["Amin", "Butana", "Nigdu", "Nilokheri", "Padhana", "Sambhli", "Taraori"],
    }),
    ("Haryana", "Kurukshetra", {
        "Ladwa": ["Babain", "Bapa", "Bhadson", "Dhanora", "Ladwa", "Niwarsi", "Radaur"],
        "Pehowa": ["Arunai", "Bherian", "Bhor Saidan", "Gumthala Garhu", "Ismailabad", "Pehowa", "Siana Saidan"],
        "Shahbad": ["Ajrana Kalan", "Dhanani", "Jhansa", "Kalsana", "Nalvi", "Shahbad Markanda"],
        "Thanesar": ["Amin", "Bir Pipli", "Darra Kalan", "Jyotisar", "Mirzapur", "Pipli", "Thanesar", "Umri"],
    }),
    ("Haryana", "Mahendragarh", {
        "Ateli": ["Ateli", "Bajariya", "Bihali", "Kheri", "Uninda"],
        "Kanina": ["Bhojawas", "Chelawa", "Kanina", "Khor", "Sehlang"],
        "Mahendragarh": ["Bairawas", "Dewas", "Khatod", "Mahendragarh", "Nangal Sirohi", "Pali"],
        "Nangal Choudhary": ["Bamanwas", "Chhilro", "Dholera", "Nangal Choudhary", "Sirohi Bahali"],
        "Narnaul": ["Dharson", "Hudina", "Kultajpur", "Narnaul", "Nasibpur", "Nizampur"],
    }),
    ("Haryana", "Nuh", {
        "Ferozepur Jhirka": ["Agon", "Biwan", "Ferozepur Jhirka", "Mandi Khera", "Nagina", "Sakras"],
        "Nuh": ["Adbar", "Akera", "Ghasera", "Malab", "Nuh", "Rojka Meo", "Salamba", "Tauru"],
        "Punahana": ["Bisru", "Jamalgarh", "Pinangwan", "Punahana", "Singar"],
        "Taoru": ["Bawla", "Bissar Akbarpur", "Chilla", "Didhara", "Mohammadpur Ahir", "Taoru"],
    }),
    ("Haryana", "Palwal", {
        "Hathin": ["Bahin", "Bhond", "Gohpur", "Hathin", "Mandkola", "Uttawar"],
        "Hodal": ["Banchari", "Bhulwana", "Hassanpur", "Hodal", "Karman", "Sondhad"],
        "Palwal": ["Alawalpur", "Asawata", "Baghola", "Bamni Khera", "Dhatir", "Gadpuri", "Palwal", "Prithla"],
    }),
    ("Haryana", "Panchkula", {
        "Kalka": ["Billa", "Kalka", "Morni", "Pinjore", "Surajpur"],
        "Panchkula": ["Alipur", "Barwala", "Bhatouli", "Kot", "Mansa Devi", "Panchkula", "Raipur Rani", "Ramgarh"],
        "Raipur Rani": ["Bataur", "Hangola", "Mauli", "Moujpur", "Raipur Rani", "Samlehri"],
    }),
    ("Haryana", "Panipat", {
        "Bapoli": ["Adhmi", "Bapoli", "Chhajpur", "Goela Kalan", "Sanoli Khurd"],
        "Israna": ["Ahaula", "Brahman Majra", "Israna", "Karhans", "Naultha", "Shahpur"],
        "Madlauda": ["Atawala", "Bhandari", "Joshi", "Madlauda", "Nara", "Urlana Kalan"],
        "Panipat": ["Babail", "Barsat", "Binjhol", "Daher", "Kabul Bagh", "Panipat", "Sewah", "Ugra Kheri"],
        "Samalkha": ["Beholi", "Chulkana", "Diwana", "Hathwala", "Jaurasi", "Patti Kalyana", "Samalkha"],
    }),
    ("Haryana", "Rewari", {
        "Bawal": ["Asalwas", "Bawal", "Banipur", "Bhatgaon", "Jaisinghpur Khera", "Kasola", "Sulakha"],
        "Kosli": ["Bharawas", "Dahina", "Guraora", "Kosli", "Lisan", "Nahar"],
        "Rewari": ["Bharawas", "Dharuhera", "Gokalgarh", "Jatusana", "Khol", "Masani", "Rewari"],
    }),
    ("Haryana", "Rohtak", {
        "Kalanaur": ["Baniyani", "Gudhan", "Kalanaur", "Lahli", "Nigana", "Pilana"],
        "Meham": ["Bainsi", "Bhaini Bhairon", "Farmana", "Lakhan Majra", "Madina", "Meham", "Mokhra"],
        "Rohtak": ["Asthal Bohar", "Bhalaut", "Bohr", "Kharawar", "Kiloi", "Rohtak", "Sanghi", "Sunarian"],
        "Sampla": ["Atail", "Gandhra", "Ismaila", "Kansala", "Kharak", "Sampla"],
    }),
    ("Haryana", "Sirsa", {
        "Dabwali": ["Abubshahar", "Chautala", "Dabwali", "Desu Jodha", "Goriwala", "Odhan"],
        "Ellenabad": ["Dholpalia", "Ellenabad", "Jiwan Nagar", "Mallekan", "Pohadka"],
        "Kalanwali": ["Desu Malkana", "Kalanwali", "Kewal", "Rori", "Taruana"],
        "Rania": ["Bani", "Dhottar", "Kariwala", "Nakora", "Rania", "Sant Nagar"],
        "Sirsa": ["BajeKan", "Darbi", "Ding", "Kagdana", "Kanganpur", "Nathusari Chopta", "Sirsa"],
    }),
    ("Haryana", "Sonipat", {
        "Ganaur": ["Bega", "Datauli", "Ganaur", "Khubru", "Larsoli", "Murthal", "Rajpur"],
        "Gohana": ["Ahulana", "Baroda", "Bhainswan", "Gohana", "Kathura", "Khanpur Kalan", "Mundlana"],
        "Kharkhoda": ["Bhatgaon", "Farmana", "Kharkhoda", "Kundli", "Pipli", "Rohat", "Saidpur"],
        "Sonipat": ["Bahalgarh", "Barota", "Kundli", "Murthal", "Rai", "Rathdhana", "Sonipat"],
    }),
    ("Haryana", "Yamunanagar", {
        "Bilaspur": ["Bilaspur", "Chhachhrauli", "Kapal Mochan", "Kot", "Sadhura"],
        "Chhachhrauli": ["Buria", "Chhachhrauli", "Kalesar", "Khizrabad", "Pratap Nagar"],
        "Jagadhri": ["Buria", "Jagadhri", "Mustafabad", "Saraswati Nagar", "Yamunanagar"],
        "Radaur": ["Alahar", "Damla", "Ghumthala Rao", "Jathlana", "Radaur"],
    }),

    # ---- Madhya Pradesh (Major & central/western/eastern districts) ----
    ("Madhya Pradesh", "Bhopal", {
        "Berasia": ["Berasia", "Dhamarra", "Gunga", "Harra Kheda", "Nazeerabad"],
        "Huzur": ["Ayodhya Nagar", "Bairagarh", "Bhopal", "Kolar", "Misrod", "Neelbad", "Ratibad", "Shahpura"],
        "Kolar": ["Bairagarh Chichli", "Banjari", "Kolar", "Kolar Road", "Nayapura", "Salaiya"],
    }),
    ("Madhya Pradesh", "Indore", {
        "Depalpur": ["Betma", "Depalpur", "Gautampura", "Hatod"],
        "Dr. Ambedkar Nagar (Mhow)": ["Gawli Palasia", "Hasalpur", "Manpur", "Mhow", "Pithampur Border", "Simrol"],
        "Indore": ["Bicholi Mardana", "Indore", "Kanadia", "Lasudia", "Nipania", "Rau", "Talawali Chanda"],
        "Sanwer": ["Kshipra", "Manglia", "Palda", "Sanwer", "Solasinda"],
    }),
    ("Madhya Pradesh", "Gwalior", {
        "Bhitarwar": ["Bhitarwar", "Chinor", "Mohna"],
        "Dabra": ["Antri", "Billowa", "Dabra", "Pichhore", "Tekanpur"],
        "Gwalior": ["Gwalior", "Lashkar", "Malanpur", "Morar", "Sirohi", "Thatipur"],
    }),
    ("Madhya Pradesh", "Jabalpur", {
        "Jabalpur": ["Barela", "Bhedaghat", "Garha", "Jabalpur", "Khamaria", "Panagar", "Tilwara"],
        "Patan": ["Katangi", "Patan", "Shahpura"],
        "Sihora": ["Gosalpur", "Majholi", "Sihora"],
    }),
    ("Madhya Pradesh", "Ujjain", {
        "Badnagar": ["Badnagar", "Ingoriya", "Runija"],
        "Ghattiya": ["Ghattiya", "Panbihar", "Unhel"],
        "Nagda": ["Birlagram", "Khachrod", "Nagda"],
        "Ujjain": ["Chintaman", "Dewas Road", "Nanakeda", "Ujjain"],
    }),
    ("Madhya Pradesh", "Raisen", {
        "Goharganj": ["Mandideep", "Obaidullaganj", "Satlapur", "Tamot"],
        "Raisen": ["Bhojpur", "Raisen", "Sanchi"],
    }),
    ("Madhya Pradesh", "Sehore", {
        "Ashta": ["Ashta", "Jawer", "Kothri"],
        "Ichhawar": ["Ichhawar", "Kheri", "Veerpur"],
        "Sehore": ["Bilquisganj", "Dorrha", "Sehore", "Shyampur"],
    }),
    ("Madhya Pradesh", "Dewas", {
        "Dewas": ["Bank Note Press", "Barotha", "Bhourasa", "Dewas", "Siya"],
        "Sonkatch": ["Bhaurasa", "Pipalrawan", "Sonkatch"],
    }),

    # ---- Delhi ----
    ("Delhi", "New Delhi", {
        "Chanakyapuri": ["Chanakyapuri", "Moti Bagh", "Sarojini Nagar"],
        "Delhi Cantt": ["Delhi Cantt", "Mahipalpur", "Nangal Raya", "Palam"],
        "Vasant Vihar": ["Ghitorni", "Mehrauli", "Munirka", "Rangpuri", "Vasant Kunj", "Vasant Vihar"],
    }),
    ("Delhi", "South Delhi", {
        "Hauz Khas": ["Chhatarpur", "Chattarpur Enclave", "Hauz Khas", "Maidan Garhi", "Satbari"],
        "Mehrauli": ["Asola", "Bhati", "Dera Mandi", "Fatehpur Beri", "Jaunapur", "Mehrauli"],
        "Saket": ["Neb Sarai", "Saidulajab", "Saket", "Tigri"],
    }),
    ("Delhi", "South West Delhi", {
        "Dwarka": ["Amberhai", "Bagdola", "Bamnoli", "Bharthal", "Bijwasan", "Dwarka", "Pochanpur"],
        "Kapashera": ["Kapas Hera", "Rajokri", "Samalkha"],
        "Najafgarh": ["Chhawla", "Dhansa", "Jaffarpur Kalan", "Kair", "Najafgarh"],
    }),

    # ---- Uttar Pradesh (NCR & Major Hubs) ----
    ("Uttar Pradesh", "Gautam Buddha Nagar", {
        "Dadri": ["Bisrakh", "Chhapraula", "Dadri", "Greater Noida West", "Jarcha", "Noida Extension"],
        "Jewar": ["Dayanatpur", "Jahangirpur", "Jewar", "Rabupura", "Ranhera", "Tappal Border"],
        "Noida": ["Bhangel", "Gautam Buddha Nagar", "Noida Sector 18", "Noida Sector 62", "Noida Sector 150", "Surajpur"],
    }),
    ("Uttar Pradesh", "Ghaziabad", {
        "Ghaziabad": ["Crossings Republik", "Dasna", "Duhai", "Ghaziabad", "Indirapuram", "Raj Nagar Extension", "Vaishali"],
        "Loni": ["Banthla", "Loni", "Mandola", "Tronica City"],
        "Modinagar": ["Bhojpur", "Modinagar", "Muradnagar"],
    }),
    ("Uttar Pradesh", "Lucknow", {
        "Bakshi Ka Talab": ["Bakshi Ka Talab", "Itaunja", "Mahona"],
        "Lucknow": ["Chinhat", "Gomti Nagar", "Gosainganj", "Kakori", "Lucknow", "Shaheed Path", "Sultanpur Road"],
        "Mohanlalganj": ["Gosainganj", "Mohanlalganj", "Nagram"],
        "Sarojini Nagar": ["Amausi", "Bijnor", "Kanpur Road", "Sarojini Nagar"],
    }),

    # ---- Rajasthan (Major Hubs & NCR Corridor) ----
    ("Rajasthan", "Jaipur", {
        "Amber": ["Achrol", "Amer", "Kukas"],
        "Chomu": ["Chomu", "Govindgarh", "Kaladera"],
        "Jaipur": ["Jagatpura", "Jaipur", "Mansarovar", "Pratap Nagar", "Sitapura", "Vaishali Nagar"],
        "Sanganer": ["Bagru", "Bassi", "Muhana", "Sanganer", "Watika"],
    }),
    ("Rajasthan", "Alwar", {
        "Alwar": ["Alwar", "MIA Alwar", "Ramgarh"],
        "Behror": ["Behror", "Neemrana", "Shahjahanpur"],
        "Tijara": ["Bhiwadi", "Khushkhera", "Tapukara", "Tijara"],
    }),
    ("Rajasthan", "Kotputli-Behror", {
        "Behror": ["Behror", "Neemrana", "Shahjahanpur"],
        "Kotputli": ["Kotputli", "Paota", "Pragpura"],
    }),

    # ---- Maharashtra (Major Hubs) ----
    ("Maharashtra", "Pune", {
        "Haveli": ["Hadapsar", "Kharadi", "Loni Kalbhor", "Uruli Kanchan", "Wagholi"],
        "Maval": ["Kamshet", "Lonavala", "Talegaon Dabhade", "Vadgaon Maval"],
        "Mulshi": ["Hinjewadi", "Lavale", "Pirangut", "Sus"],
        "Pune City": ["Baner", "Bavdhan", "Kothrud", "Pune", "Viman Nagar"],
        "Shirur": ["Chakan", "Ranjangaon", "Sanaswadi", "Shirur"],
    }),
    ("Maharashtra", "Thane", {
        "Ambernath": ["Ambernath", "Badlapur", "Vangani"],
        "Bhiwandi": ["Anjur", "Bhiwandi", "Padgha", "Pimplas"],
        "Kalyan": ["Dombivli", "Kalyan", "Titwala"],
        "Thane": ["Ghodbunder", "Mira Road", "Thane"],
    }),
    ("Maharashtra", "Raigad", {
        "Alibag": ["Alibag", "Mandwa", "Rewas"],
        "Karjat": ["Karjat", "Matheran", "Neral"],
        "Khalapur": ["Khopoli", "Khalapur", "Patalganga"],
        "Panvel": ["Kalamboli", "Kharghar", "Panvel", "Taloja", "Ulwe"],
    }),

    # ---- Gujarat (Major Hubs) ----
    ("Gujarat", "Ahmedabad", {
        "Daskroi": ["Bopal", "Daskroi", "Ghuma", "Shela", "Shilaj"],
        "Dholera": ["Dholera", "Fedara", "Pachham"],
        "Sanand": ["Bavla", "Changodar", "Sanand", "Telav"],
    }),
    ("Gujarat", "Surat", {
        "Choryasi": ["Dumas", "Hazira", "Magdalla", "Vesu"],
        "Kamrej": ["Kamrej", "Kathor", "Laskana"],
        "Olpad": ["Olpad", "Sayan"],
    }),

    # ---- Karnataka (Major Hubs) ----
    ("Karnataka", "Bengaluru Urban", {
        "Anekal": ["Anekal", "Attibele", "Bommasandra", "Electronic City", "Jigani", "Sarjapur"],
        "Bengaluru East": ["KR Puram", "Mahadevapura", "Varthur", "Whitefield"],
        "Bengaluru North": ["Hebbal", "Jalahalli", "Yelahanka"],
        "Yelahanka": ["Bagalur", "Devanahalli Border", "Hesaraghatta", "Yelahanka"],
    }),
    ("Karnataka", "Bengaluru Rural", {
        "Devanahalli": ["BIAL Airport Zone", "Devanahalli", "Vijayapura"],
        "Doddaballapura": ["Doddaballapura", "Tubagere"],
        "Hoskote": ["Hoskote", "Nandagudi", "Sulibele"],
        "Nelamangala": ["Dobbaspet", "Nelamangala"],
    }),

    # ---- Telangana (Major Hubs) ----
    ("Telangana", "Rangareddy", {
        "Ibrahimpatnam": ["Adibatla", "Ibrahimpatnam", "Kongara Kalan"],
        "Maheshwaram": ["Maheshwaram", "Mankhal", "Tukkuguda"],
        "Rajendranagar": ["Attapur", "Gachibowli", "Kokapet", "Narsingi", "Rajendranagar"],
        "Shadnagar": ["Farooqnagar", "Kothur", "Shadnagar"],
        "Shamshabad": ["Mamidpally", "Shamshabad", "Tondpally"],
    }),
    ("Telangana", "Medchal-Malkajgiri", {
        "Ghatkesar": ["Edulabad", "Ghatkesar", "Pocharam"],
        "Medchal": ["Dundigal", "Gundlapochampally", "Medchal"],
        "Quthbullapur": ["Bachupally", "Kompally", "Nizampet"],
    }),

    # ---- Tamil Nadu (Major Hubs) ----
    ("Tamil Nadu", "Chengalpattu", {
        "Chengalpattu": ["Chengalpattu", "Guduvancheri", "Mahindra World City", "Maraimalai Nagar"],
        "Tambaram": ["Mudichur", "Perungalathur", "Tambaram"],
        "Thiruporur": ["Kelambakkam", "OMR Padur", "Thiruporur"],
    }),
    ("Tamil Nadu", "Coimbatore", {
        "Coimbatore North": ["Kalapatti", "Saravanampatti", "Thudiyalur"],
        "Coimbatore South": ["Madukkarai", "Podanur", "Sundarapuram"],
        "Pollachi": ["Kinathukadavu", "Pollachi"],
        "Sulur": ["Karumathampatti", "Neelambur", "Sulur"],
    }),

    # ---- Punjab (Major Hubs) ----
    ("Punjab", "Sahibzada Ajit Singh Nagar", {
        "Derabassi": ["Derabassi", "Lalru", "Zirakpur"],
        "Kharar": ["Kharar", "Kurali", "Landran", "New Chandigarh (Mullanpur)"],
        "Mohali": ["Aerocity", "IT City Mohali", "Mohali", "Sohana"],
    }),
    ("Punjab", "Ludhiana", {
        "Jagraon": ["Jagraon", "Mullanpur Dakha", "Sidhwan Bet"],
        "Khanna": ["Doraha", "Khanna", "Payal"],
        "Ludhiana East": ["Kohara", "Ludhiana", "Sahnewal"],
        "Ludhiana West": ["Baddowal", "Hambran", "Mullanpur"],
    }),
]


def upgrade() -> None:
    conn = op.get_bind()
    now = datetime.now(timezone.utc)

    for state_name, district_name, tehsil_map in TEHSILS_AND_VILLAGES:
        state_id = conn.execute(
            sa.text(
                "SELECT id FROM geo_units "
                "WHERE tenant_id IS NULL AND parent_id IS NULL AND level = 'state' AND lower(name) = lower(:name) "
                "LIMIT 1"
            ),
            {"name": state_name},
        ).scalar()
        if state_id is None:
            continue

        district_id = conn.execute(
            sa.text(
                "SELECT id FROM geo_units "
                "WHERE tenant_id IS NULL AND parent_id = :pid AND level = 'district' AND lower(name) = lower(:name) "
                "LIMIT 1"
            ),
            {"pid": state_id, "name": district_name},
        ).scalar()
        if district_id is None:
            continue

        for tehsil_name, villages in tehsil_map.items():
            tehsil_id = conn.execute(
                sa.text(
                    "SELECT id FROM geo_units "
                    "WHERE tenant_id IS NULL AND parent_id = :pid AND level = 'tehsil' AND lower(name) = lower(:name) "
                    "LIMIT 1"
                ),
                {"pid": district_id, "name": tehsil_name},
            ).scalar()

            if tehsil_id is None:
                tehsil_id = uuid.uuid4()
                conn.execute(
                    sa.text(
                        "INSERT INTO geo_units (id, tenant_id, parent_id, level, name, code, created_at, updated_at) "
                        "VALUES (:id, NULL, :pid, 'tehsil', :name, NULL, :now, :now)"
                    ),
                    {"id": tehsil_id, "pid": district_id, "name": tehsil_name, "now": now},
                )

            for village_name in villages:
                existing_v = conn.execute(
                    sa.text(
                        "SELECT id FROM geo_units "
                        "WHERE tenant_id IS NULL AND parent_id = :pid AND level = 'village' AND lower(name) = lower(:name) "
                        "LIMIT 1"
                    ),
                    {"pid": tehsil_id, "name": village_name},
                ).scalar()

                if existing_v is None:
                    conn.execute(
                        sa.text(
                            "INSERT INTO geo_units (id, tenant_id, parent_id, level, name, code, created_at, updated_at) "
                            "VALUES (:id, NULL, :pid, 'village', :name, NULL, :now, :now)"
                        ),
                        {"id": uuid.uuid4(), "pid": tehsil_id, "name": village_name, "now": now},
                    )


def downgrade() -> None:
    pass
