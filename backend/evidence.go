package main

import "time"

type appraisalEvidence struct {
	ID       string      `json:"id"`
	Revision string      `json:"revision,omitempty"`
	Part     string      `json:"part"`
	Code     string      `json:"code"`
	Sample   bool        `json:"sample"`
	At       time.Time   `json:"at"`
	Image    string      `json:"image,omitempty"`
	Result   observation `json:"result"`
	Range    []int       `json:"range,omitempty"`
}

func makeEvidence(revision, code, slot, part, front, extra string, sample bool, result observation, priceRange []int, savedAt time.Time) []appraisalEvidence {
	pictures := []appraisalEvidence{}
	if slot != "extra" && (front != "" || sample) {
		pictures = append(pictures, appraisalEvidence{
			ID: revision + "-front", Revision: revision, Part: "front", Code: code, Sample: sample, At: savedAt,
			Image: front, Result: result, Range: priceRange,
		})
	}
	if slot != "front" && (extra != "" || (slot == "extra" || slot == "both") && sample) {
		switch part {
		case "back", "corner", "surface":
		default:
			part = "other"
		}
		pictures = append(pictures, appraisalEvidence{
			ID: revision + "-extra", Revision: revision, Part: part, Code: code, Sample: sample, At: savedAt,
			Image: extra, Result: result, Range: priceRange,
		})
	}
	return pictures
}
