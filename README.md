# Foxglove Ultimate Annotator: Timeline & MCAP Slicer

A professional, end-to-end robotics data annotation pipeline for Foxglove Studio. This project bridges the gap between browser-based visual annotation and heavy-duty, memory-safe data extraction.

## Architecture

This project is split into two components to bypass browser memory limitations when handling massive `.mcap` files:

1. **The Visual Frontend (TypeScript/React):** A Foxglove Studio extension featuring a **DaVinci Resolve-style** visual timeline. Users can scrub playback, drag handles to define time windows, link cross-sensor events using identical event names, and selectively export "Instruction Configs".
2. **The Backend Slicer (Python):** A robust script that reads the exported Config JSON and safely slices massive, gigabyte `.mcap` files into lightweight, machine-learning-ready Ground Truth bags.

---

## 1. Installing the Foxglove Plugin

### Prerequisites
* Node.js (v18 or higher)
* Foxglove Studio

### Installation
1. Clone this repository.
2. Install dependencies:
   ```bash
   npm install

   ---

## Author
**[Agahan Yuldashev & Sawfan Bin Seruji]** Project — [Hochschule Karlsruhe – University of Applied Sciences (HKA)]
GitHub: [@Frato70](https://github.com/Frato70)
