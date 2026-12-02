// ZO447-44: builds the project report as a PDF in the browser (jsPDF) and
// returns it as a Blob that the workspace shows in the Report tab.
// Bookmarks: Summary, one per floor, and one per task under its floor.
// Uses renderPdfToCanvas() from workspace-client.js for the floor plans.

const REPORT_STATUSES = [
  ["open", "Open", "#0284c7"],
  ["in_progress", "In progress", "#d97706"],
  ["done", "Done", "#059669"],
];

// Dark text on light pin colors so the number stays readable.
function pinTextColor(color) {
  const match = /^#?([0-9a-f]{6})$/i.exec(color || "");
  if (!match) return "#ffffff";
  const n = parseInt(match[1], 16);
  const brightness = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return brightness > 180 ? "#18181b" : "#ffffff";
}

const reportStatus = (status) =>
  REPORT_STATUSES.find(([value]) => value === status) || [status, status, "#52525b"];

const isImageMedia = (media) => {
  const type = (media.media_type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(
    media.original_name || media.file_key || "",
  );
};

const loadImageElement = (src) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load image"));
    image.src = src;
  });

async function loadReportImage(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not fetch media");
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await loadImageElement(objectUrl);
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return {
      image: canvas.toDataURL("image/jpeg", 0.82),
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function preloadReportMedia(floors) {
  await Promise.all(
    floors.flatMap((floor) =>
      floor.tasks.map(async (task) => {
        const loaded = await Promise.all(
          (task.media || []).map(async (item) => {
            if (!isImageMedia(item)) return item;
            try {
              return { ...item, ...(await loadReportImage(item.public_url)) };
            } catch (error) {
              console.error(
                "Could not load report media:",
                item.original_name,
                error,
              );
              return item;
            }
          }),
        );
        task.mediaImages = loaded.filter((item) => item.image);
        task.mediaFiles = loaded.filter((item) => !item.image);
      }),
    ),
  );
}

async function buildProjectReport(projectId, currentUser) {
  const response = await fetch(
    "/projects/" + encodeURIComponent(projectId) + "/report-data",
  );
  if (!response.ok) throw new Error(await response.text());
  const { project, floors } = await response.json();
  await preloadReportMedia(floors);

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const newPage = () => {
    doc.addPage();
    y = margin;
  };
  const ensureSpace = (needed) => {
    if (y + needed > pageHeight - margin) {
      newPage();
      return true;
    }
    return false;
  };
  const pageNumber = () => doc.getNumberOfPages();

  const text = (value, x, size, { bold = false, color = "#18181b" } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    doc.text(String(value), x, y);
  };

  const heading = (value, subtitle) => {
    text(value, margin, 20, { bold: true });
    y += 18;
    if (subtitle) {
      text(subtitle, margin, 10, { color: "#71717a" });
      y += 10;
    }
    y += 14;
  };

  const sectionTitle = (value) => {
    ensureSpace(40);
    text(value.toUpperCase(), margin, 9, { bold: true, color: "#71717a" });
    y += 8;
    doc.setDrawColor("#e4e4e7");
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
  };

  const countByStatus = (tasks) =>
    REPORT_STATUSES.map(([value]) => tasks.filter((task) => task.status === value).length);

  const byCreated = (a, b) => new Date(a.created_at) - new Date(b.created_at);
  floors.forEach((floor) => floor.tasks.sort(byCreated));
  const allTasks = floors.flatMap((floor) => floor.tasks);

  doc.setProperties({
    title: project.name + " report",
    author: currentUser || "",
    creator: "StudentsPlangrid",
  });
  doc.setDisplayMode("fullwidth", "continuous", "UseOutlines");

  // ---- Summary page ----
  doc.outline.add(null, "Summary", { pageNumber: 1 });
  heading(
    project.name,
    "Task report - generated " + new Date().toLocaleString() + (currentUser ? " by " + currentUser : ""),
  );

  const stats = [["Total tasks", allTasks.length, "#18181b"]].concat(
    REPORT_STATUSES.map(([, label, color], i) => [label, countByStatus(allTasks)[i], color]),
  );
  const boxWidth = (contentWidth - 12 * (stats.length - 1)) / stats.length;
  stats.forEach(([label, value, color], i) => {
    const x = margin + i * (boxWidth + 12);
    doc.setDrawColor("#e4e4e7");
    doc.setFillColor("#fafafa");
    doc.roundedRect(x, y, boxWidth, 56, 6, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(color);
    doc.text(String(value), x + 12, y + 28);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor("#71717a");
    doc.text(label, x + 12, y + 44);
  });
  y += 56 + 28;

  const simpleTable = (columns, rows) => {
    const drawHeader = () => {
      columns.forEach(([label, x]) =>
        text(label, margin + x, 9, { bold: true, color: "#71717a" }),
      );
      y += 14;
    };
    drawHeader();
    rows.forEach((row) => {
      if (ensureSpace(18)) drawHeader();
      row.forEach((value, i) => text(value, margin + columns[i][1], 10));
      y += 16;
    });
    y += 16;
  };

  sectionTitle("Floors");
  if (floors.length === 0) {
    text("This building has no floors yet.", margin, 10, { color: "#71717a" });
    y += 24;
  } else {
    simpleTable(
      [["Floor", 0], ["Tasks", 260], ["Open", 320], ["In progress", 380], ["Done", 460]],
      floors.map((floor) => [
        doc.splitTextToSize(floor.name, 250)[0],
        floor.tasks.length,
        ...countByStatus(floor.tasks),
      ]),
    );
  }

  sectionTitle("Tasks by assignee");
  const assignees = new Map();
  allTasks.forEach((task) => {
    const name = task.assigned_to || "Unassigned";
    assignees.set(name, (assignees.get(name) || 0) + 1);
  });
  if (assignees.size === 0) {
    text("No tasks yet.", margin, 10, { color: "#71717a" });
    y += 24;
  } else {
    simpleTable(
      [["Assignee", 0], ["Tasks", 260]],
      [...assignees.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => [doc.splitTextToSize(name, 250)[0], count]),
    );
  }

  // ---- One section per floor ----
  const columns = { number: 0, task: 24, status: 230, assigned: 310, created: 430 };
  const mediaColumns = 3;
  const mediaGap = 10;
  const mediaImageHeight = 82;
  const mediaCellHeight = mediaImageHeight + 30;
  const mediaWidth = contentWidth - columns.task - 8;
  const mediaCellWidth = (mediaWidth - mediaGap * (mediaColumns - 1)) / mediaColumns;
  const mediaX = margin + columns.task + 4;
  const closeUpSize = 110;

  const drawTaskHeader = () => {
    doc.setFillColor("#f4f4f5");
    doc.rect(margin, y - 11, contentWidth, 18, "F");
    [["#", "number"], ["Task", "task"], ["Status", "status"], ["Assigned to", "assigned"], ["Created", "created"]]
      .forEach(([label, key]) => text(label, margin + columns[key] + 4, 9, { bold: true, color: "#52525b" }));
    y += 20;
  };

  const drawTaskMedia = (task, index) => {
    const images = task.mediaImages || [];
    const files = task.mediaFiles || [];
    if (images.length === 0 && files.length === 0) return;

    const continuation = () => {
      text(`${index + 1}. ${task.name} (continued)`, margin, 10, { bold: true });
      y += 16;
    };

    if (ensureSpace(20)) continuation();
    text("Media", mediaX, 8, { bold: true, color: "#71717a" });
    y += 12;

    for (let start = 0; start < images.length; start += mediaColumns) {
      if (ensureSpace(mediaCellHeight)) continuation();
      const rowTop = y;
      images.slice(start, start + mediaColumns).forEach((item, col) => {
        const x = mediaX + col * (mediaCellWidth + mediaGap);
        const scale = Math.min(
          mediaCellWidth / item.width,
          mediaImageHeight / item.height,
        );
        const drawWidth = item.width * scale;
        const drawHeight = item.height * scale;
        doc.setDrawColor("#e4e4e7");
        doc.rect(x, rowTop, mediaCellWidth, mediaImageHeight, "S");
        doc.addImage(
          item.image,
          "JPEG",
          x + (mediaCellWidth - drawWidth) / 2,
          rowTop + (mediaImageHeight - drawHeight) / 2,
          drawWidth,
          drawHeight,
        );
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor("#52525b");
        const caption = [
          item.original_name,
          item.uploaded_by,
          new Date(item.created_at).toLocaleDateString(),
        ]
          .filter(Boolean)
          .join(" · ");
        doc.text(
          doc.splitTextToSize(caption, mediaCellWidth).slice(0, 3),
          x,
          rowTop + mediaImageHeight + 9,
        );
      });
      y = rowTop + mediaCellHeight + 4;
    }

    files.forEach((item) => {
      if (ensureSpace(14)) continuation();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor("#52525b");
      doc.text(
        doc.splitTextToSize(
          "Attachment: " + (item.original_name || "file"),
          mediaWidth,
        ),
        mediaX,
        y,
      );
      y += 11;
    });
    y += 4;
  };

  for (const floor of floors) {
    newPage();
    const floorBookmark = doc.outline.add(null, floor.name, { pageNumber: pageNumber() });
    heading(floor.name, floor.tasks.length + " task" + (floor.tasks.length === 1 ? "" : "s"));

    const plan = floor.pdfUrl ? await reportPlanImage(floor.pdfUrl, floor.tasks, floor.id).catch(() => null) : null;
    if (plan) {
      const scale = Math.min(contentWidth / plan.width, 340 / plan.height);
      const width = plan.width * scale;
      const height = plan.height * scale;
      doc.setDrawColor("#e4e4e7");
      doc.rect(margin, y, width, height, "S");
      doc.addImage(plan.image, "JPEG", margin, y, width, height);
      y += height + 24;
    }

    if (floor.tasks.length === 0) {
      text("No tasks on this floor.", margin, 10, { color: "#71717a" });
      continue;
    }

    floor.tasks.forEach((task, index) => {
      doc.setFontSize(10);
      const nameLines = doc.splitTextToSize(task.name, columns.status - columns.task - 10);
      doc.setFontSize(9);
      const descriptionLines = task.description
        ? doc.splitTextToSize(task.description, contentWidth - columns.task - 8)
        : [];
      const closeUpSpace = task.closeUp ? closeUpSize + 8 : 0;
      const hasMedia = (task.mediaImages?.length || 0) + (task.mediaFiles?.length || 0) > 0;
      const mediaSpace = hasMedia
        ? 12 +
          ((task.mediaImages?.length || 0) > 0 ? mediaCellHeight + 4 : 0) +
          (task.mediaFiles?.length || 0) * 11
        : 0;
      const rowHeight =
        nameLines.length * 13 + descriptionLines.length * 11 + 12 + closeUpSpace + mediaSpace;

      // The header goes on the same page as the first task.
      if (ensureSpace(rowHeight + (index === 0 ? 20 : 0)) || index === 0) drawTaskHeader();
      doc.outline.add(floorBookmark, index + 1 + ". " + task.name, { pageNumber: pageNumber() });

      const [, statusText, statusColor] = reportStatus(task.status);
      const rowTop = y;
      doc.setFillColor(task.color || "#22c55e");
      doc.setDrawColor("#a1a1aa");
      doc.circle(margin + 10, y - 3.5, 7, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(pinTextColor(task.color || "#22c55e"));
      doc.text(String(index + 1), margin + 10, y - 0.5, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor("#18181b");
      doc.text(nameLines, margin + columns.task + 4, y);
      text(statusText, margin + columns.status + 4, 10, { bold: true, color: statusColor });
      text(doc.splitTextToSize(task.assigned_to || "Unassigned", 112)[0], margin + columns.assigned + 4, 10);
      text(new Date(task.created_at).toLocaleDateString(), margin + columns.created + 4, 10);
      y += nameLines.length * 13;

      if (descriptionLines.length) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor("#52525b");
        doc.text(descriptionLines, margin + columns.task + 4, y);
        y += descriptionLines.length * 11;
      }

      if (task.closeUp) {
        doc.setDrawColor("#e4e4e7");
        doc.rect(mediaX, y, closeUpSize, closeUpSize, "S");
        doc.addImage(task.closeUp, "JPEG", mediaX, y, closeUpSize, closeUpSize);
        y += closeUpSpace;
      }

      drawTaskMedia(task, index);

      y = Math.max(y, rowTop + 16);
      doc.setDrawColor("#f4f4f5");
      doc.line(margin, y - 4, pageWidth - margin, y - 4);
      y += 8;
    });
  }

  // ---- Page footers ----
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor("#a1a1aa");
    doc.text(project.name, margin, pageHeight - 24);
    doc.text("Page " + i + " of " + total, pageWidth - margin, pageHeight - 24, { align: "right" });
  }

  return doc.output("blob");
}

// Renders a floor plan with numbered pins that match the task table.
async function reportPlanImage(pdfUrl, tasks, sheetId) {
  const canvas = await renderPdfToCanvas(pdfUrl);
  const context = canvas.getContext("2d");
  const radius = Math.max(14, Math.round(canvas.width / 45));

  // Drawings saved in this browser go under the pins.
  context.lineWidth = Math.max(3, canvas.width / 250);
  context.lineCap = "round";
  context.lineJoin = "round";
  loadMarkup(sheetId).forEach((stroke) => {
    context.beginPath();
    stroke.points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.strokeStyle = stroke.color;
    context.stroke();
  });

  tasks.forEach((task, index) => {
    context.beginPath();
    context.arc(task.x_coord, task.y_coord, radius, 0, Math.PI * 2);
    context.fillStyle = task.color || "#22c55e";
    context.fill();
    context.lineWidth = Math.max(2, radius / 5);
    context.strokeStyle = "#3f3f46";
    context.stroke();
    context.fillStyle = pinTextColor(task.color || "#22c55e");
    context.font = "bold " + Math.round(radius * 1.1) + "px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(index + 1), task.x_coord, task.y_coord + 1);
  });

  // A square crop around each pin, kept inside the plan's edges.
  const size = Math.round(Math.min(canvas.width, canvas.height) / 4);
  tasks.forEach((task) => {
    const left = Math.max(0, Math.min(canvas.width - size, task.x_coord - size / 2));
    const top = Math.max(0, Math.min(canvas.height - size, task.y_coord - size / 2));
    const crop = document.createElement("canvas");
    crop.width = size;
    crop.height = size;
    crop.getContext("2d").drawImage(canvas, left, top, size, size, 0, 0, size, size);
    task.closeUp = crop.toDataURL("image/jpeg", 0.85);
  });

  return {
    image: canvas.toDataURL("image/jpeg", 0.8),
    width: canvas.width,
    height: canvas.height,
  };
}
