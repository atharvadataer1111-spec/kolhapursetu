"""PDF of a collective civic representation, in English or Marathi.

Rendered from the frozen representation content (never from live data), with the Windows
"Nirmala UI" font and HarfBuzz text shaping so Devanagari conjuncts are correct and the text is
selectable. No KMC logo, seal, signature or endorsement is drawn; the independence disclaimer is
always printed. No citizen's name or mobile number is included (the content holds none)."""

from datetime import datetime
from pathlib import Path

from fpdf import FPDF
from fpdf.fonts import FontFace

from app.core.errors import api_error

ORANGE = (245, 130, 32)
BRAND_STRONG = (176, 78, 12)
INK = (41, 41, 41)
MUTED = (102, 102, 102)
LINE = (241, 229, 219)
TINT = (255, 241, 229)
DIGITS_MR = str.maketrans("0123456789", "०१२३४५६७८९")

CATEGORY = {
    "roads_potholes": ("Roads and potholes", "रस्ते व खड्डे"),
    "water_supply": ("Water supply", "पाणीपुरवठा"),
    "drainage_sewage": ("Drainage and sewage", "गटार व सांडपाणी"),
    "garbage_management": ("Garbage management", "कचरा व्यवस्थापन"),
    "public_sanitation": ("Public sanitation", "सार्वजनिक स्वच्छता"),
    "streetlights": ("Streetlights", "पथदिवे"),
    "public_transport": ("Public transport", "सार्वजनिक वाहतूक"),
    "traffic_road_safety": ("Traffic and road safety", "वाहतूक व रस्ते सुरक्षा"),
    "public_health": ("Public health", "सार्वजनिक आरोग्य"),
    "parks_public_spaces": ("Parks and public spaces", "उद्याने व सार्वजनिक जागा"),
    "environment": ("Environment", "पर्यावरण"),
    "encroachment_public_spaces": ("Encroachment of public spaces", "सार्वजनिक जागांवरील अतिक्रमण"),
    "infrastructure_facilities": ("Infrastructure and facilities", "पायाभूत सुविधा"),
    "heritage_tourism": ("Heritage and tourism", "वारसा व पर्यटन"),
    "other": ("Other", "इतर"),
}
VERIFICATION = {
    "not_reviewed": ("Not reviewed", "पडताळणी झालेली नाही"),
    "awaiting_review": ("Awaiting Kolhapur Setu review", "कोल्हापूर सेतू पडताळणीच्या प्रतीक्षेत"),
    "under_verification": ("Under verification by Kolhapur Setu", "कोल्हापूर सेतूकडून पडताळणी सुरू"),
    "verified": ("Verified by Kolhapur Setu", "कोल्हापूर सेतूकडून पडताळणी पूर्ण"),
    "info_required": ("Additional information required", "अधिक माहिती आवश्यक"),
    "duplicate": ("Duplicate", "दुहेरी"),
    "rejected": ("Rejected", "नाकारले"),
}
REASON = {
    "mayor": ("Mayor", "महापौर"),
    "deputy_mayor": ("Deputy Mayor", "उपमहापौर"),
    "commissioner": ("Municipal Commissioner", "महानगरपालिका आयुक्त"),
    "prabhag_corporator": ("Corporator of the affected prabhag", "संबंधित प्रभागाचे नगरसेवक"),
    "category_department": ("Proposed routing for the issue category", "समस्येच्या प्रकारानुसार प्रस्तावित मार्ग"),
}
OFFICE = {"mayor": ("Mayor", "महापौर"), "deputyMayor": ("Deputy Mayor", "उपमहापौर"), "commissioner": ("Municipal Commissioner", "महानगरपालिका आयुक्त")}
NOTE = {
    "citywide_no_prabhag_corporators": ("Citywide issue: no single prabhag, so prabhag corporators are not listed.",
                                        "शहरव्यापी समस्या: एक विशिष्ट प्रभाग नसल्याने प्रभाग नगरसेवकांची नावे दिलेली नाहीत."),
    "no_department_for_category": ("No routing department is configured for this category.",
                                   "या प्रकारासाठी कोणताही विभाग मार्ग निश्चित केलेला नाही."),
    "office_without_current_holder": ("An office has no current holder in the directory: {office}.",
                                      "निर्देशिकेत या पदासाठी सध्याचे पदाधिकारी नाहीत: {office}."),
    "no_current_corporators": ("No current corporators are listed for prabhag {ward}.",
                               "प्रभाग {ward} साठी सध्याचे नगरसेवक नोंदलेले नाहीत."),
}

L = {
    "brand": ("KOLHAPUR SETU", "कोल्हापूर सेतू"),
    "module": ("JAN AWAAZ – COLLECTIVE CIVIC REPRESENTATION", "जन आवाज – सामूहिक नागरी निवेदन"),
    "priority": ("HIGH PRIORITY – COLLECTIVE CIVIC ISSUE", "उच्च प्राधान्य – सामूहिक नागरी समस्या"),
    "draft": ("DRAFT – pending verification by Kolhapur Setu. Not yet verified.",
              "मसुदा – कोल्हापूर सेतूच्या पडताळणीच्या प्रतीक्षेत. अद्याप पडताळणी झालेली नाही."),
    "final": ("Verified by Kolhapur Setu. Awaiting authorised dispatch: this document has not been delivered to any office by this portal.",
              "कोल्हापूर सेतूकडून पडताळणी पूर्ण. अधिकृत पाठवणीच्या प्रतीक्षेत: हे निवेदन या पोर्टलने कोणत्याही कार्यालयाला पोहोचवलेले नाही."),
    "reference": ("Reference", "संदर्भ क्रमांक"),
    "version": ("Version", "आवृत्ती"),
    "generated": ("Generated", "तयार केले"),
    "subject": ("Subject", "विषय"),
    "category": ("Category", "प्रकार"),
    "area": ("Affected area", "प्रभावित क्षेत्र"),
    "prabhag": ("Prabhag {n}", "प्रभाग क्र. {n}"),
    "citywide": ("Citywide (Kolhapur city)", "शहरव्यापी (कोल्हापूर शहर)"),
    "location": ("Location", "ठिकाण"),
    "location_details": ("Location details", "ठिकाणाचा तपशील"),
    "raised_on": ("Raised on", "नोंदवले"),
    "support": ("Community support", "नागरिकांचा पाठिंबा"),
    "support_line": ("{at} unique registered citizens supported this issue when it reached the threshold of {thr} on {date}. Current supporters: {now}.",
                     "{date} रोजी {thr} पाठिंब्यांची मर्यादा पूर्ण झाली तेव्हा {at} नोंदणीकृत नागरिकांनी या समस्येला पाठिंबा दिला होता. सध्याचे पाठिंबे: {now}."),
    "verification": ("Verification status", "पडताळणी स्थिती"),
    "description": ("Description of the issue", "समस्येचे वर्णन"),
    "impact": ("Impact on the community", "नागरिकांवरील परिणाम"),
    "requested": ("Action requested", "अपेक्षित कार्यवाही"),
    "supporting": ("Supporting information", "पूरक माहिती"),
    "photos": ("Photographs submitted with the issue", "समस्येसोबत दिलेली छायाचित्रे"),
    "recipients": ("Intended recipients", "अपेक्षित प्राप्तकर्ते"),
    "recipients_note": ("These are the intended recipients for an authorised dispatch. Listing them does not mean they have received this representation.",
                        "अधिकृत पाठवणीसाठीचे हे अपेक्षित प्राप्तकर्ते आहेत. यादीत नाव असणे म्हणजे त्यांना हे निवेदन मिळाले असे नाही."),
    "name": ("Name", "नाव"),
    "designation": ("Designation", "पद"),
    "basis": ("Basis", "कारण"),
    "unverified": ("not verified", "पडताळणी नाही"),
    "notes": ("Notes on recipients", "प्राप्तकर्त्यांविषयी टीप"),
    "privacy": ("Personal details of citizens who raised or supported this issue are not included.",
                "समस्या नोंदवणाऱ्या किंवा पाठिंबा देणाऱ्या नागरिकांची वैयक्तिक माहिती यात समाविष्ट नाही."),
    "disclaimer": ("Kolhapur Setu is an independent citizen portal, not an official KMC website. This representation is not issued, "
                   "endorsed or authorised by Kolhapur Municipal Corporation. Reaching a support threshold makes an issue eligible for "
                   "escalation; it is not proof that any authority has received or acted on it.",
                   "कोल्हापूर सेतू हे स्वतंत्र नागरिक पोर्टल आहे, कोल्हापूर महानगरपालिकेचे अधिकृत संकेतस्थळ नाही. हे निवेदन कोल्हापूर "
                   "महानगरपालिकेने जारी, समर्थित किंवा अधिकृत केलेले नाही. पाठिंब्याची मर्यादा पूर्ण झाल्याने समस्या पुढे पाठवण्यास पात्र ठरते; "
                   "कोणत्याही प्राधिकरणाला ती मिळाली किंवा त्यावर कार्यवाही झाली याचा तो पुरावा नाही."),
    "page": ("Page {n} of {total}", "पृष्ठ {n} / {total}"),
}


def _i(lang: str) -> int:
    return 1 if lang == "mr" else 0


def _num(n, lang: str) -> str:
    return str(n).translate(DIGITS_MR) if lang == "mr" else str(n)


def _date(iso: str, lang: str) -> str:
    d = datetime.fromisoformat(iso)
    return _num(d.strftime("%d-%m-%Y"), lang)


class _Doc(FPDF):
    def __init__(self, lang: str, reference: str):
        super().__init__(format="A4")
        self.lang = lang
        self.reference = reference

    def footer(self):
        self.set_y(-14)
        self.set_font("ks", "", 7.5)
        self.set_text_color(*MUTED)
        i = _i(self.lang)
        self.cell(0, 5, f"{L['brand'][i]} · {self.reference}", align="L")
        self.set_x(self.l_margin)
        self.cell(0, 5, L["page"][i].format(n=_num(self.page_no(), self.lang), total=_num("{nb}", "en")), align="R")


def render(content: dict, lang: str, photo_paths: list[Path], font_path: Path) -> bytes:
    if not font_path.exists():
        raise api_error(503, "pdf_unavailable", "The PDF font is not available on this server; use the print view instead.")
    i = _i(lang)
    pdf = _Doc(lang, content["reference"])
    pdf.add_font("ks", "", str(font_path), collection_font_number=0)
    pdf.add_font("ks", "B", str(font_path), collection_font_number=1)
    pdf.set_text_shaping(True)
    pdf.set_auto_page_break(True, margin=18)
    pdf.set_margins(16, 14, 16)
    pdf.alias_nb_pages("{nb}")
    pdf.add_page()
    w = pdf.epw

    def para(text: str, size=10.0, style="", color=INK, h=5.2):
        pdf.set_font("ks", style, size)
        pdf.set_text_color(*color)
        pdf.multi_cell(w, h, text, new_x="LMARGIN", new_y="NEXT")

    def heading(text: str):
        pdf.ln(2.5)
        pdf.set_font("ks", "B", 11)
        pdf.set_text_color(*BRAND_STRONG)
        pdf.multi_cell(w, 6, text, new_x="LMARGIN", new_y="NEXT")
        pdf.set_draw_color(*LINE)
        pdf.line(pdf.l_margin, pdf.get_y(), pdf.l_margin + w, pdf.get_y())
        pdf.ln(1.5)

    def field(label: str, value: str):
        pdf.set_font("ks", "B", 9.5)
        pdf.set_text_color(*MUTED)
        pdf.cell(42, 5.4, label)
        pdf.set_font("ks", "", 9.5)
        pdf.set_text_color(*INK)
        pdf.multi_cell(w - 42, 5.4, value, new_x="LMARGIN", new_y="NEXT")

    # header band
    pdf.set_fill_color(*ORANGE)
    pdf.rect(0, 0, pdf.w, 4, "F")
    pdf.set_font("ks", "B", 15)
    pdf.set_text_color(*BRAND_STRONG)
    pdf.cell(w, 8, L["brand"][i], new_x="LMARGIN", new_y="NEXT")
    para(L["module"][i], 11, "B", INK, 6)
    pdf.ln(1)
    pdf.set_fill_color(*TINT)
    pdf.set_font("ks", "B", 10)
    pdf.set_text_color(*BRAND_STRONG)
    pdf.multi_cell(w, 7, L["priority"][i], fill=True, align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1)
    para(L["final" if content["kind"] == "final" else "draft"][i], 9, "B", INK if content["kind"] == "final" else BRAND_STRONG)
    pdf.ln(2)

    field(L["reference"][i], content["reference"])
    field(L["version"][i], f"{_num(content['version'], lang)} ({'final' if content['kind'] == 'final' else 'draft'})" if lang == "en"
          else f"{_num(content['version'], lang)} ({'अंतिम' if content['kind'] == 'final' else 'मसुदा'})")
    field(L["generated"][i], _date(content["generated_at"], lang))
    field(L["subject"][i], content["title"])
    field(L["category"][i], CATEGORY.get(content["category"], (content["category"],) * 2)[i])
    field(L["area"][i], L["prabhag"][i].format(n=_num(content["ward"], lang)) if content["scope"] == "prabhag" else L["citywide"][i])
    field(L["location"][i], content["location"])
    if content.get("location_details"):
        field(L["location_details"][i], content["location_details"])
    field(L["raised_on"][i], _date(content["raised_on"], lang))
    field(L["verification"][i], VERIFICATION.get(content["verification_status"], (content["verification_status"],) * 2)[i])

    heading(L["support"][i])
    para(L["support_line"][i].format(at=_num(content["support_at_threshold"], lang), thr=_num(content["threshold_required"], lang),
                                     date=_date(content["threshold_reached_at"], lang), now=_num(content["support_count"], lang)))

    heading(L["description"][i])
    para(content["description"])
    heading(L["impact"][i])
    para(content["community_impact"])
    heading(L["requested"][i])
    para(content["requested_action"])
    if content.get("supporting_info"):
        heading(L["supporting"][i])
        para(content["supporting_info"])

    if photo_paths:
        heading(L["photos"][i])
        col_w = (w - 6) / 2
        x0 = pdf.l_margin
        for n, p in enumerate(photo_paths):
            ph = content["photos"][n] if n < len(content["photos"]) else {"width": 4, "height": 3}
            img_h = min(70.0, col_w * ph["height"] / max(1, ph["width"]))
            img_w = img_h * ph["width"] / max(1, ph["height"])
            if n % 2 == 0:
                if pdf.get_y() + img_h > pdf.page_break_trigger:
                    pdf.add_page()
                row_y = pdf.get_y()
            x = x0 + (n % 2) * (col_w + 6)
            try:
                pdf.image(str(p), x=x, y=row_y, w=img_w, h=img_h)
            except Exception:  # an unreadable stored photo must not stop the document
                pass
            if n % 2 == 1 or n == len(photo_paths) - 1:
                pdf.set_y(row_y + 72)

    heading(L["recipients"][i])
    para(L["recipients_note"][i], 8.5, "", MUTED, 4.6)
    pdf.ln(1)
    cols = (30, 38, 32)
    pdf.set_draw_color(*LINE)
    pdf.set_text_color(*INK)
    pdf.set_font("ks", "", 8.5)
    with pdf.table(col_widths=cols, width=w, line_height=4.8, text_align="LEFT", borders_layout="HORIZONTAL_LINES",
                   headings_style=FontFace(emphasis="BOLD", color=INK, fill_color=TINT), repeat_headings=1,
                   cell_fill_color=(255, 255, 255), cell_fill_mode="ALL") as table:
        head = table.row()
        for label in (L["name"][i], L["designation"][i], L["basis"][i]):
            head.cell(label)
        for r in content["recipients"]:
            name = (r["name_mr"] if lang == "mr" else r["name_en"]) or "—"
            desig = r["designation_mr"] if lang == "mr" else r["designation_en"]
            if not r["is_verified"]:
                desig = f"{desig} ({L['unverified'][i]})"
            basis = "; ".join(REASON.get(x, (x, x))[i] for x in r["reasons"])
            row = table.row()
            for v in (name, desig, basis):
                row.cell(v)

    notes = content.get("recipient_notes") or []
    if notes:
        heading(L["notes"][i])
        for nt in notes:
            tpl = NOTE.get(nt.get("code"), (nt.get("code", ""),) * 2)[i]
            para("• " + tpl.format(office=OFFICE.get(nt.get("office", ""), (nt.get("office", ""),) * 2)[i], ward=_num(nt.get("ward", ""), lang)), 9)

    pdf.ln(3)
    para(L["privacy"][i], 8.5, "", MUTED, 4.6)
    pdf.ln(1.5)
    pdf.set_fill_color(*TINT)
    pdf.set_font("ks", "", 8.5)
    pdf.set_text_color(*INK)
    pdf.multi_cell(w, 4.8, L["disclaimer"][i], fill=True, new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())
