export class DateUtil {
  /**
   * Adds a specified number of hours to a given date
   * @param date - The starting date
   * @param hours - Number of hours to add
   * @returns New Date object with added hours
   */
  static addHours(date: Date, hours: number): Date {
    const result = new Date(date);
    result.setHours(result.getHours() + hours);
    return result;
  }

  /**
   * Converts a day name to the next occurrence of that day from today
   * @param dayName - Day name (monday, tuesday, etc.)
   * @returns Date object for the next occurrence of that day
   */
  static getNextDayDate(dayName: string): Date {
    const dayMap: { [key: string]: number } = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };

    const lowerDay = dayName.toLowerCase();
    const targetDay = dayMap[lowerDay];
    if (targetDay === undefined) {
      throw new Error(`Invalid day name: ${dayName}`);
    }

    const today = new Date();
    const currentDay = today.getDay();
    let daysToAdd = targetDay - currentDay;

    // If the target day is today or has already passed this week, get next week's occurrence
    // Enhanced: Do not suggest today as per booking rules
    if (daysToAdd <= 0) {
      daysToAdd += 7;
    } else if (daysToAdd === 0) {
      daysToAdd = 7; // Skip today
    }

    const nextDayDate = new Date(today);
    nextDayDate.setDate(today.getDate() + daysToAdd);
    return nextDayDate;
  }

  /**
   * Parses a time string and returns hours and minutes
   * @param timeStr - Time string (e.g., "10 am", "2:30 pm", "14:30", "10am", "2 pm")
   * @returns Object with hours and minutes
   */
  static parseTime(timeStr: string): { hours: number; minutes: number } {
    const cleanTime = timeStr.toLowerCase().trim().replace(/\s+/g, ''); // Remove spaces for flexibility

    // Enhanced regex to handle more formats: HH:mm, H am/pm, HHmm am/pm, etc.
    const timeMatch = cleanTime.match(/^(\d{1,2})(?::?(\d{2}))?(am|pm)?$/i);
    if (!timeMatch) {
      throw new Error(`Invalid time format: ${timeStr}`);
    }

    let hours = parseInt(timeMatch[1], 10);
    const minutes = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const period = timeMatch[3]?.toLowerCase();

    if (period) {
      // 12-hour format
      if (period === 'pm' && hours !== 12) {
        hours += 12;
      } else if (period === 'am' && hours === 12) {
        hours = 0;
      }
    } // Else assume 24-hour if no am/pm

    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new Error(`Invalid time values: ${timeStr}`);
    }

    return { hours, minutes };
  }

  /**
   * Parses a date string into a Date object, supporting various formats
   * @param dateStr - Date string (e.g., "monday", "september 23", "2025-09-23", "23/09/2025")
   * @returns Date object or null if invalid
   */
  static parseDate(dateStr: string): Date | null {
    const cleanStr = dateStr.toLowerCase().trim();

    // Day name (e.g., "monday")
    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    if (dayNames.includes(cleanStr)) {
      try {
        return this.getNextDayDate(cleanStr);
      } catch {
        return null;
      }
    }

    // YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanStr)) {
      const date = new Date(cleanStr);
      return isNaN(date.getTime()) ? null : date;
    }

    // DD/MM/YYYY or DD-MM-YYYY
    const dmMatch = cleanStr.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if (dmMatch) {
      const date = new Date(parseInt(dmMatch[3]), parseInt(dmMatch[2]) - 1, parseInt(dmMatch[1]));
      return isNaN(date.getTime()) ? null : date;
    }

    // Month Day [Year] (e.g., "september 23", "sep 23rd", "23 september 2025")
    const months: { [k: string]: number } = {
      january: 0, jan: 0, february: 1, feb: 1, march: 2, mar: 2,
      april: 3, apr: 3, may: 4, june: 5, jun: 5, july: 6, jul: 6,
      august: 7, aug: 7, september: 8, sep: 8, sept: 8,
      october: 9, oct: 9, november: 10, nov: 10, december: 11, dec: 11,
    };
    const monthDayRegex = new RegExp(
      `(${Object.keys(months).join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?`,
      'i'
    );
    const dayMonthRegex = new RegExp(
      `(\\d{1,2})(?:st|nd|rd|th)?\\s+(${Object.keys(months).join('|')})(?:\\s*,?\\s*(\\d{4}))?`,
      'i'
    );

    let match = cleanStr.match(monthDayRegex);
    if (match) {
      const month = months[match[1].toLowerCase()];
      const day = parseInt(match[2], 10);
      const year = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();
      const date = new Date(year, month, day);
      return isNaN(date.getTime()) ? null : date;
    }

    match = cleanStr.match(dayMonthRegex);
    if (match) {
      const day = parseInt(match[1], 10);
      const month = months[match[2].toLowerCase()];
      const year = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();
      const date = new Date(year, month, day);
      return isNaN(date.getTime()) ? null : date;
    }

    // Fallback to native Date parse
    const fallback = new Date(cleanStr);
    return isNaN(fallback.getTime()) ? null : fallback;
  }

  /**
   * Parses a date/time string and returns a Date object
   * @param dateTimeStr - Date/time string (e.g., "monday 10 am", "september 23 2:30 pm", "2025-09-23 14:00")
   * @returns Date object
   */
  static parseDateTime(dateTimeStr: string): Date {
    const parts = dateTimeStr.toLowerCase().trim().split(/\s+/);

    if (parts.length < 1) {
      throw new Error(`Invalid date/time format: ${dateTimeStr}`);
    }

    // Try to extract date and time separately
    let datePart = '';
    let timePart = '';
    let hasTime = false;

    for (const part of parts) {
      if (part.match(/\d{1,2}(?::\d{2})?(am|pm)?/i)) {
        timePart += (timePart ? ' ' : '') + part;
        hasTime = true;
      } else {
        datePart += (datePart ? ' ' : '') + part;
      }
    }

    const date = this.parseDate(datePart || dateTimeStr);
    if (!date) {
      throw new Error(`Invalid date part: ${datePart || dateTimeStr}`);
    }

    if (hasTime && timePart) {
      const time = this.parseTime(timePart);
      date.setHours(time.hours, time.minutes, 0, 0);
    } else {
      // Default to start of day if no time
      date.setHours(0, 0, 0, 0);
    }

    return date;
  }

  /**
   * Formats a Date object to YYYY-MM-DD format
   * @param date - Date object
   * @returns Formatted date string
   */
  static formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Formats a Date object to HH:mm format
   * @param date - Date object
   * @returns Formatted time string
   */
  static formatTime(date: Date): string {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  /**
   * Checks if a date is a working day (Monday-Saturday)
   * @param date - Date object
   * @returns True if it's a working day
   */
  static isWorkingDay(date: Date): boolean {
    const day = date.getDay();
    return day >= 1 && day <= 6; // Monday = 1, Saturday = 6
  }

  /**
   * Gets the next working day from a given date
   * @param date - Starting date
   * @returns Next working day
   */
  static getNextWorkingDay(date: Date): Date {
    const nextDay = new Date(date);
    nextDay.setDate(date.getDate() + 1);

    while (!this.isWorkingDay(nextDay)) {
      nextDay.setDate(nextDay.getDate() + 1);
    }

    return nextDay;
  }

  /**
   * Checks if a date is in the future (after today)
   * @param date - Date to check
   * @returns True if future date
   */
  static isFutureDate(date: Date): boolean {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date > today;
  }
}