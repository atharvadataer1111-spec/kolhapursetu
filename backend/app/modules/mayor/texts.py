"""Labels and prefilled wording (English / Marathi) for the one-click requests.

The Mayor sees and can edit every prefilled text before sending. The wording asks for information; it
never reads as a formal municipal order or a compliance notice."""

from app.modules.mayor.models import TaskType

_MR = str.maketrans("0123456789", "०१२३४५६७८९")

CATEGORY = {
    "en": {"roads": "Roads", "water_supply": "Water supply", "drainage": "Drainage", "garbage_sanitation": "Garbage and sanitation",
           "streetlights": "Streetlights", "public_health": "Public health", "public_facilities": "Public facilities",
           "traffic_infrastructure": "Traffic and infrastructure", "other": "Other"},
    "mr": {"roads": "रस्ते", "water_supply": "पाणीपुरवठा", "drainage": "ड्रेनेज", "garbage_sanitation": "कचरा व स्वच्छता",
           "streetlights": "पथदिवे", "public_health": "सार्वजनिक आरोग्य", "public_facilities": "सार्वजनिक सुविधा",
           "traffic_infrastructure": "वाहतूक व पायाभूत सुविधा", "other": "इतर"},
}
STATUS = {
    "en": {"submitted": "Submitted", "under_review": "Under review", "in_progress": "In progress", "resolved": "Resolved", "rejected": "Rejected"},
    "mr": {"submitted": "सादर", "under_review": "पुनरावलोकनात", "in_progress": "काम सुरू", "resolved": "निवारण झाले", "rejected": "नाकारली"},
}
KIND = {
    "en": {TaskType.PLATFORM_TASK: "Follow-up", TaskType.EXPLANATION: "Explanation requested", TaskType.PROGRESS_REPORT: "Progress report requested",
           TaskType.INSPECTION: "Inspection requested", TaskType.WARD_SURVEY: "Survey requested",
           TaskType.DEPARTMENT_COORDINATION: "Department coordination", TaskType.COORDINATION_MESSAGE: "Coordination message",
           TaskType.FEASIBILITY: "Feasibility assessment requested"},
    "mr": {TaskType.PLATFORM_TASK: "पाठपुरावा", TaskType.EXPLANATION: "स्पष्टीकरणाची विनंती", TaskType.PROGRESS_REPORT: "प्रगती अहवालाची विनंती",
           TaskType.INSPECTION: "पाहणीची विनंती", TaskType.WARD_SURVEY: "सर्वेक्षणाची विनंती",
           TaskType.DEPARTMENT_COORDINATION: "विभाग समन्वय", TaskType.COORDINATION_MESSAGE: "समन्वय संदेश",
           TaskType.FEASIBILITY: "व्यवहार्यता मूल्यांकनाची विनंती"},
}
ASK = {
    "en": {
        TaskType.PLATFORM_TASK: "Please follow up on this matter and report the action taken here.",
        TaskType.EXPLANATION: "Please explain: (1) why it remains unresolved, (2) the action taken so far, and (3) the expected resolution date.",
        TaskType.PROGRESS_REPORT: "Please report the work completed so far, the work remaining, any obstacles, and the expected completion date.",
        TaskType.INSPECTION: "Please arrange a site inspection and share the findings with photographs.",
        TaskType.WARD_SURVEY: "Please survey the affected area and answer the questions below.",
        TaskType.DEPARTMENT_COORDINATION: "Please coordinate with the departments concerned and report the agreed next steps.",
        TaskType.COORDINATION_MESSAGE: "Please review this matter and reply here.",
        TaskType.FEASIBILITY: "Please assess technical feasibility, likely cost, time needed and any constraints.",
    },
    "mr": {
        TaskType.PLATFORM_TASK: "कृपया या विषयाचा पाठपुरावा करून केलेल्या कार्यवाहीची माहिती येथे द्यावी.",
        TaskType.EXPLANATION: "कृपया स्पष्ट करावे: (१) निवारण प्रलंबित असण्याचे कारण, (२) आतापर्यंतची कार्यवाही, (३) निवारणाची अपेक्षित तारीख.",
        TaskType.PROGRESS_REPORT: "कृपया पूर्ण झालेले काम, शिल्लक काम, अडचणी व पूर्णत्वाची अपेक्षित तारीख कळवावी.",
        TaskType.INSPECTION: "कृपया प्रत्यक्ष पाहणी करून निष्कर्ष छायाचित्रांसह कळवावेत.",
        TaskType.WARD_SURVEY: "कृपया बाधित भागाचे सर्वेक्षण करून खालील प्रश्नांची उत्तरे द्यावीत.",
        TaskType.DEPARTMENT_COORDINATION: "कृपया संबंधित विभागांशी समन्वय साधून ठरलेली पुढील पावले कळवावीत.",
        TaskType.COORDINATION_MESSAGE: "कृपया हा विषय पाहून येथे उत्तर द्यावे.",
        TaskType.FEASIBILITY: "कृपया तांत्रिक व्यवहार्यता, अंदाजे खर्च, लागणारा कालावधी व मर्यादा यांचे मूल्यांकन करावे.",
    },
}
SURVEY = {
    "en": {"objective": "Find out how far the problem extends and how many residents it affects.",
           "questions": ["How many households or establishments are affected?", "Since when has the problem existed?",
                         "What has already been done about it?", "What action do you recommend?"]},
    "mr": {"objective": "समस्येची व्याप्ती व बाधित रहिवाशांची संख्या जाणून घेणे.",
           "questions": ["किती कुटुंबे किंवा आस्थापना बाधित आहेत?", "समस्या कधीपासून आहे?", "यापूर्वी काय कार्यवाही झाली आहे?", "आपण कोणती कार्यवाही सुचवता?"]},
}


def digits(value, lang: str) -> str:
    return str(value).translate(_MR) if lang == "mr" else str(value)


def area(ward: int | None, lang: str) -> str:
    if ward is None:
        return "Citywide" if lang == "en" else "संपूर्ण शहर"
    return f"Prabhag {ward}" if lang == "en" else f"प्रभाग क्र. {digits(ward, lang)}"


def compose_title(kind: TaskType, subject: str, lang: str) -> str:
    return f"{KIND[lang][kind]}: {subject}"[:200]


def complaint_intro(c, days: int, lang: str) -> str:
    d = digits(days, lang)
    if lang == "mr":
        since = "आज नोंदवली." if days == 0 else f"नोंदणीपासून {d} दिवस."
        return (f"तक्रार {c.reference}: “{c.title}” ({CATEGORY['mr'][c.category]}, {area(c.ward_number, 'mr')}, {c.location}). "
                f"सद्यस्थिती: {STATUS['mr'][c.status]}. {since}")
    since = "Submitted today." if days == 0 else f"{d} day{'' if days == 1 else 's'} since it was submitted."
    return (f"Complaint {c.reference}: “{c.title}” ({CATEGORY['en'][c.category]}, {area(c.ward_number, 'en')}, {c.location}). "
            f"Current status: {STATUS['en'][c.status]}. {since}")


def group_intro(category: str, ward: int, location: str, total: int, open_: int, lang: str) -> str:
    if lang == "mr":
        return (f"वारंवार येणारी समस्या: {CATEGORY['mr'][category]}, {area(ward, 'mr')}, {location}. "
                f"संबंधित तक्रारी {digits(total, 'mr')}, त्यापैकी प्रलंबित {digits(open_, 'mr')}.")
    return (f"Recurring problem: {CATEGORY['en'][category]}, {area(ward, 'en')}, {location}. "
            f"{total} related complaints, {open_} still open.")


def issue_intro(i, lang: str) -> str:
    n, thr = digits(i.support_count, lang), digits(i.threshold_required, lang)
    if lang == "mr":
        return f"जन आवाज विषय {i.reference}: “{i.title}” ({area(i.ward_number, 'mr')}, {i.location}). समर्थक {n}, आवश्यक मर्यादा {thr}."
    return f"Jan Awaaz issue {i.reference}: “{i.title}” ({area(i.ward_number, 'en')}, {i.location}). {n} unique supporters; threshold {thr}."


def idea_intro(i, lang: str) -> str:
    n = digits(i.support_count, lang)
    if lang == "mr":
        return f"नागरिक कल्पना {i.reference}: “{i.title}” ({area(i.ward_number, 'mr')}). समर्थक {n}."
    return f"Citizen idea {i.reference}: “{i.title}” ({area(i.ward_number, 'en')}). {n} supporter{'' if i.support_count == 1 else 's'}."


# ---------- the Commissioner's departmental task categories ----------
_T = TaskType
KIND["en"].update({
    _T.COMPLAINT_INVESTIGATION: "Complaint investigation", _T.FIELD_INSPECTION: "Field inspection", _T.MAINTENANCE: "Maintenance",
    _T.PUBLIC_HEALTH: "Public health", _T.WATER_SUPPLY: "Water supply", _T.DRAINAGE: "Drainage", _T.ROAD_REPAIR: "Road repair",
    _T.SANITATION: "Sanitation", _T.STREET_LIGHTING: "Street lighting", _T.DEPARTMENT_REPORT: "Departmental report",
    _T.DEPARTMENT_SURVEY: "Survey", _T.ADMIN_COORDINATION: "Administrative coordination",
})
KIND["mr"].update({
    _T.COMPLAINT_INVESTIGATION: "तक्रार चौकशी", _T.FIELD_INSPECTION: "प्रत्यक्ष पाहणी", _T.MAINTENANCE: "देखभाल",
    _T.PUBLIC_HEALTH: "सार्वजनिक आरोग्य", _T.WATER_SUPPLY: "पाणीपुरवठा", _T.DRAINAGE: "ड्रेनेज", _T.ROAD_REPAIR: "रस्ता दुरुस्ती",
    _T.SANITATION: "स्वच्छता", _T.STREET_LIGHTING: "पथदिवे", _T.DEPARTMENT_REPORT: "विभागीय अहवाल",
    _T.DEPARTMENT_SURVEY: "सर्वेक्षण", _T.ADMIN_COORDINATION: "प्रशासकीय समन्वय",
})
ASK["en"].update({
    _T.COMPLAINT_INVESTIGATION: "Please investigate this matter and report: the cause, the action taken so far, and the expected resolution date.",
    _T.FIELD_INSPECTION: "Please inspect the site and report the findings with dated photographs.",
    _T.MAINTENANCE: "Please carry out or schedule the maintenance needed and report the work done with photographs.",
    _T.PUBLIC_HEALTH: "Please assess the public-health concern and report the measures taken.",
    _T.WATER_SUPPLY: "Please examine the water-supply problem and report the cause, the action taken and the expected restoration date.",
    _T.DRAINAGE: "Please examine the drainage problem and report the action taken and the expected completion date.",
    _T.ROAD_REPAIR: "Please assess the road damage and report the repair plan and expected completion date.",
    _T.SANITATION: "Please examine the sanitation problem and report the action taken.",
    _T.STREET_LIGHTING: "Please check the street lighting and report the repairs made or planned.",
    _T.DEPARTMENT_REPORT: "Please send a short departmental report on this matter: status, work done, pending work and obstacles.",
    _T.DEPARTMENT_SURVEY: "Please survey the affected area and report how far the problem extends and what you recommend.",
    _T.ADMIN_COORDINATION: "Please coordinate on this matter and report the agreed next steps.",
})
ASK["mr"].update({
    _T.COMPLAINT_INVESTIGATION: "कृपया या विषयाची चौकशी करून कारण, आतापर्यंतची कार्यवाही व निवारणाची अपेक्षित तारीख कळवावी.",
    _T.FIELD_INSPECTION: "कृपया जागेची प्रत्यक्ष पाहणी करून निष्कर्ष दिनांकित छायाचित्रांसह कळवावेत.",
    _T.MAINTENANCE: "कृपया आवश्यक देखभाल करून किंवा तिचे नियोजन करून केलेल्या कामाची माहिती छायाचित्रांसह द्यावी.",
    _T.PUBLIC_HEALTH: "कृपया सार्वजनिक आरोग्याच्या प्रश्नाचे मूल्यांकन करून केलेल्या उपाययोजना कळवाव्यात.",
    _T.WATER_SUPPLY: "कृपया पाणीपुरवठ्याच्या समस्येची तपासणी करून कारण, केलेली कार्यवाही व पुरवठा पूर्ववत होण्याची अपेक्षित तारीख कळवावी.",
    _T.DRAINAGE: "कृपया ड्रेनेजच्या समस्येची तपासणी करून केलेली कार्यवाही व पूर्णत्वाची अपेक्षित तारीख कळवावी.",
    _T.ROAD_REPAIR: "कृपया रस्त्याच्या नुकसानीचे मूल्यांकन करून दुरुस्तीचे नियोजन व पूर्णत्वाची अपेक्षित तारीख कळवावी.",
    _T.SANITATION: "कृपया स्वच्छतेच्या समस्येची तपासणी करून केलेली कार्यवाही कळवावी.",
    _T.STREET_LIGHTING: "कृपया पथदिव्यांची तपासणी करून केलेली किंवा नियोजित दुरुस्ती कळवावी.",
    _T.DEPARTMENT_REPORT: "कृपया या विषयावर थोडक्यात विभागीय अहवाल पाठवावा: सद्यस्थिती, झालेले काम, प्रलंबित काम व अडचणी.",
    _T.DEPARTMENT_SURVEY: "कृपया बाधित भागाचे सर्वेक्षण करून समस्येची व्याप्ती व आपली शिफारस कळवावी.",
    _T.ADMIN_COORDINATION: "कृपया या विषयावर समन्वय साधून ठरलेली पुढील पावले कळवावीत.",
})