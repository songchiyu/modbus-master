// @ts-check
// 统一注册所有 IPC 处理（命令：渲染进程 invoke → 主进程）。
import { dialog } from 'electron';
import { CH } from '../../shared/channels.js';
import { listPorts } from '../services/serialPorts.js';
import { saveProject, loadProject } from '../services/projectStore.js';

/**
 * @param {import('electron').IpcMain} ipcMain
 * @param {import('../modbus/ConnectionManager.js').ConnectionManager} manager
 */
export function registerIpc(ipcMain, manager) {
  ipcMain.handle(CH.connect, async (_e, id) => { await manager.startConnection(id); return { ok: true }; });
  ipcMain.handle(CH.disconnect, async (_e, id) => { await manager.stopConnection(id); return { ok: true }; });
  ipcMain.handle(CH.writeReg, async (_e, p) => { await manager.writeReg(p.id, p.slaveId, p.addr, p.value); return { ok: true }; });
  ipcMain.handle(CH.writeCoil, async (_e, p) => { await manager.writeCoil(p.id, p.slaveId, p.addr, p.on); return { ok: true }; });
  ipcMain.handle(CH.writeMultipleRegisters, async (_e, p) => { await manager.writeRegs(p.id, p.slaveId, p.addr, p.values); return { ok: true }; });
  ipcMain.handle(CH.setProject, async (_e, project) => { await manager.replaceProject(project); return { ok: true }; });
  ipcMain.handle(CH.replan, async (_e, { id }) => { manager.replan(id); return { ok: true }; });
  ipcMain.handle(CH.readOnce, async (_e, { id }) => { await manager.readOnce(id); return { ok: true }; });
  ipcMain.handle(CH.listPorts, async () => listPorts());
  ipcMain.handle(CH.scanSlaves, async (_e, { id }) => manager.scanSlaves(id));
  ipcMain.handle(CH.saveProject, async (_e, { path, project }) => { await saveProject(path, project); return { ok: true }; });
  ipcMain.handle(CH.openProject, async (_e, { path }) => loadProject(path));
  ipcMain.handle(CH.saveProjectDialog, async (_e, project) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '保存工程',
      defaultPath: (project?.name || '工程') + '.mbproj',
      filters: [{ name: 'MBMaster 工程', extensions: ['mbproj'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    await saveProject(filePath, project);
    return { canceled: false, path: filePath };
  });
  ipcMain.handle(CH.openProjectDialog, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: '打开工程',
      filters: [{ name: 'MBMaster 工程', extensions: ['mbproj'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths || !filePaths[0]) return { canceled: true };
    const project = await loadProject(filePaths[0]);
    await manager.replaceProject(project);
    return { canceled: false, path: filePaths[0], project };
  });
  ipcMain.handle(CH.saveCsvDialog, async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '保存 CSV 记录',
      defaultPath: 'MBMaster-' + new Date().toISOString().slice(0, 10) + '.csv',
      filters: [{ name: 'CSV 文件', extensions: ['csv'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    return { canceled: false, path: filePath };
  });
  ipcMain.handle(CH.startRecord, async (_e, { id, path }) => manager.startRecord(id, path));
  ipcMain.handle(CH.stopRecord, async (_e, { id }) => manager.stopRecord(id));
}
