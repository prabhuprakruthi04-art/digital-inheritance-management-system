/**
 * Web Desktop / Browser OS Notification Service
 * Manages OS native desktop notification permissions and triggers popup alerts.
 */

export const isNotificationSupported = () => {
  return typeof window !== "undefined" && "Notification" in window;
};

export const getNotificationPermission = () => {
  if (!isNotificationSupported()) return "unsupported";
  return Notification.permission; // "default", "granted", "denied"
};

export const requestNotificationPermission = async () => {
  if (!isNotificationSupported()) {
    console.warn("Desktop notifications not supported in this browser.");
    return "unsupported";
  }

  try {
    const permission = await Notification.requestPermission();
    return permission;
  } catch (error) {
    console.error("Error requesting notification permission:", error);
    return Notification.permission;
  }
};

/**
 * Triggers a native Browser / Desktop OS Notification Popup
 * 
 * @param {string} title Notification header
 * @param {Object} options Configuration options
 * @param {string} [options.body] Notification description/content
 * @param {string} [options.icon] Icon image URL
 * @param {string} [options.tag] Tag to group duplicate notifications
 * @param {Function} [options.onClick] Click event handler
 * @returns {Notification|null}
 */
export const triggerDesktopNotification = (title, options = {}) => {
  if (!isNotificationSupported()) {
    return null;
  }

  const defaultIcon =
    options.icon ||
    "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2310b981'><path d='M12 2L3 7v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-9-5zm0 18c-4.04-1.12-7-5.18-7-9.5V8.3l7-3.89 7 3.89v4.2c0 4.32-2.96 8.38-7 9.5z'/></svg>";

  const config = {
    body: options.body || "Digital Inheritance Management System Alert",
    icon: defaultIcon,
    badge: defaultIcon,
    tag: options.tag || `dims-alert-${Date.now()}`,
    renotify: true,
    silent: false,
    ...options,
  };

  if (Notification.permission === "granted") {
    try {
      const notification = new window.Notification(title, config);

      if (options.onClick) {
        notification.onclick = (event) => {
          window.focus();
          options.onClick(event);
          notification.close();
        };
      }

      return notification;
    } catch (err) {
      console.warn("Failed to create desktop notification:", err);
      return null;
    }
  } else if (Notification.permission !== "denied") {
    // Request permission on the fly
    Notification.requestPermission().then((permission) => {
      if (permission === "granted") {
        return triggerDesktopNotification(title, options);
      }
    });
  }

  return null;
};

export default {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  triggerDesktopNotification,
};
