// WP2-004 changes only the following display sites in updateTodayCalc.
// Keep comparing the entire function (including every calculation) to Stage 1.
export function withDailyDisplay(source) {
  return source
    .replace("            const savedRental = Number(dailyFixed[isoDate]) || 0;\n" +
             "            const savedTax = Number(dailyTax[isoDate]) || 0;\n" +
             "            const savedDayNet = existingDay.shiftCash - savedRental - existingDay.shiftWear - savedTax;\n", "")
    .replace("${savedDayNet < 0 ? '-' : '+'}฿${fmt(Math.abs(savedDayNet))}",
             "${existingDay.netProfit < 0 ? '' : '+'}${wholeBaht(existingDay.netProfit)}")
    .replace("if (lastSavedDay === isoDate && existingDay.shiftCount > 0) {",
             "if (!editingId && existingDay.shiftCount > 0) {")
    .replace("el.heroNet.textContent = `${fullDayNet < 0 ? '-' : ''}฿${fmt(Math.abs(fullDayNet))}`;",
             "el.heroNet.textContent = wholeBaht(existingDay.netProfit);")
    .replace("el.heroNet.textContent = (displayNet < 0 ? '-฿' : '฿') + fmt(Math.abs(displayNet));",
             "el.heroNet.textContent = wholeBaht(displayNet);");
}
